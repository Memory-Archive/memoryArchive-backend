import type { Request, Response } from "express";
import { IsNull } from "typeorm";
import { env } from "../../config/env";
import { AppDataSource } from "../../DB/DBconnection";
import { DBService } from "../../DB/db.service";
import { AuthSession, PasswordResetToken, User } from "../../DB/models";
import { sendMail, type MailMessage } from "../../utils/email/mailer";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from "../../utils/errors/app.error";
import { successResponse } from "../../utils/response/success.response";
import { hashPassword, verifyPassword } from "../../utils/security/hash";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  generateRefreshToken,
  hashToken,
  signAccessToken,
} from "../../utils/security/token";
import type { ForgotPasswordDTO, LoginDTO, RefreshTokenDTO, ResetPasswordDTO, SignupDTO } from "./auth.validation";

class AuthService {
  private readonly userModel = new DBService(User);
  private readonly sessionModel = new DBService(AuthSession);
  private readonly resetTokenModel = new DBService(PasswordResetToken);

  // POST /auth/signup
  // Check for a taken email/username (friendly 409), hash the password, insert the user.
  // The unique indexes still guard against races: a concurrent duplicate insert
  // surfaces as ER_DUP_ENTRY, which the global error handler turns into a 409.
  signup = async (req: Request, res: Response): Promise<Response> => {
    const { username, email, password, displayName } = req.body as SignupDTO;

    // withDeleted: soft-deleted users still occupy the unique email/username in MySQL.
    const existing = await this.userModel.findOne({
      where: [{ email }, { username }],
      select: { id: true, email: true },
      withDeleted: true,
    });
    if (existing) {
      throw new ConflictException(
        existing.email === email ? "Email is already registered" : "Username is already taken",
      );
    }

    const user = await this.userModel.create({
      username,
      email,
      passwordHash: await hashPassword(password),
      displayName: displayName ?? null,
    });

    // save() returns the entity we passed in, so strip the hash before responding.
    const { passwordHash: _omit, ...safeUser } = user;
    return successResponse(res, { status: 201, message: "Account created", data: { user: safeUser } });
  };

  // POST /auth/login
  // Verify credentials, open a new AuthSession (one per login/device) and return
  // a short-lived access token (JWT) plus a long-lived refresh token (opaque, stored hashed).
  login = async (req: Request, res: Response): Promise<Response> => {
    const { email, password, deviceName } = req.body as LoginDTO;

    // passwordHash is `select: false` on the entity, so add it explicitly.
    // The query builder skips soft-deleted users (deleted_at IS NOT NULL) by default.
    const user = await this.userModel.repo
      .createQueryBuilder("user")
      .addSelect("user.passwordHash")
      .where("user.email = :email", { email })
      .getOne();

    // Same message for both failure cases.
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException("Invalid email or password");
    }

    // Checked only after the password, so account status isn't leaked to someone guessing.
    if (user.status !== "active") {
      throw new ForbiddenException("This account is disabled");
    }

    const tokens = await this.openSession(req, user.id, deviceName ?? null);

    const now = new Date();
    await this.userModel.update({ id: user.id }, { lastLoginAt: now });

    const { passwordHash: _omit, ...safeUser } = user;
    return successResponse(res, {
      message: "Logged in",
      data: { user: { ...safeUser, lastLoginAt: now }, ...tokens },
    });
  };

  /**
   * Creates an AuthSession row and the token pair that belongs to it.
   * The raw refresh token is returned to the client once and never stored;
   * the access token carries the session id (`sid`) so it can be checked against revocation.
   * Reused by /refresh for rotation.
   */
  private openSession = async (req: Request, userId: string, deviceName: string | null) => {
    const refreshToken = generateRefreshToken();

    const session = await this.sessionModel.create({
      userId,
      refreshTokenHash: hashToken(refreshToken),
      deviceName,
      ipAddress: req.ip ?? null,
      userAgent: req.get("user-agent")?.slice(0, 512) ?? null,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
    });

    return {
      tokenType: "Bearer" as const,
      accessToken: signAccessToken({ sub: userId, sid: session.id }),
      accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken,
      refreshTokenExpiresAt: session.expiresAt,
    };
  };

  // POST /auth/refresh
  // Hash the incoming token, find a session that is not revoked and not expired,
  // rotate: revoke it and issue a new session + tokens.
  refresh = async (req: Request, res: Response): Promise<Response> => {
    const { refreshToken } = req.body as RefreshTokenDTO;
    const invalid = () => new UnauthorizedException("Invalid or expired refresh token");

    // Only the hash is stored, so look the session up by hashing what the client sent.
    const session = await this.sessionModel.findOneBy({ refreshTokenHash: hashToken(refreshToken) });
    if (!session) throw invalid();

    // A revoked token being presented again means it was used twice: either the
    // client or an attacker holds a stale copy. We can't tell which, so end every
    // session for that user and make them log in again.
    if (session.revokedAt) {
      await this.sessionModel.update({ userId: session.userId, revokedAt: IsNull() }, { revokedAt: new Date() });
      throw invalid();
    }

    if (session.expiresAt <= new Date()) throw invalid();

    // Claim the token atomically: only one request can flip revokedAt from NULL,
    // so two concurrent refreshes with the same token can't both succeed.
    const claimed = await this.sessionModel.update({ id: session.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    if (claimed === 0) throw invalid();

    // The account may have been disabled or deleted since login (soft-deleted users are excluded here).
    const user = await this.userModel.findOneBy({ id: session.userId });
    if (!user || user.status !== "active") throw invalid();

    const tokens = await this.openSession(req, user.id, session.deviceName);
    return successResponse(res, { message: "Token refreshed", data: tokens });
  };

  // POST /auth/logout
  // Revoke the session that owns this refresh token. Idempotent: an unknown, expired
  // or already-revoked token still gets 200, since the end state (logged out) is the same.
  logout = async (req: Request, res: Response): Promise<Response> => {
    const { refreshToken } = req.body as RefreshTokenDTO;

    // revokedAt IS NULL keeps the original revocation time on repeat logouts.
    await this.sessionModel.update(
      { refreshTokenHash: hashToken(refreshToken), revokedAt: IsNull() },
      { revokedAt: new Date() },
    );

    return successResponse(res, { message: "Logged out" });
  };

  // POST /auth/forgot-password
  // Always the same 200 response, whether or not the email belongs to an account,
  // so this endpoint can't be used to find out who is registered.
  // For an active account: cancel any earlier unused links, store the SHA-256 hash of a new
  // random token (valid 30 min, single use), and email the raw token as a link.
  // The email is sent without awaiting it, so the response time is the same for
  // known and unknown emails; a send failure is only logged.
  forgotPassword = async (req: Request, res: Response): Promise<Response> => {
    const { email } = req.body as ForgotPasswordDTO;
    const response = () =>
      successResponse(res, { message: "If an account exists for this email, a reset link has been sent" });

    // Soft-deleted users are excluded by default; disabled ones are skipped below.
    const user = await this.userModel.findOne({
      where: { email },
      select: { id: true, email: true, displayName: true, username: true, status: true },
    });
    if (!user || user.status !== "active") return response();

    const token = generateRefreshToken(); // 256 random bits, URL-safe
    const now = new Date();

    await AppDataSource.transaction(async (manager) => {
      // Only the newest link works: requesting again invalidates older ones.
      await manager.update(PasswordResetToken, { userId: user.id, usedAt: IsNull() }, { usedAt: now });
      await manager.insert(PasswordResetToken, {
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt: new Date(now.getTime() + RESET_TOKEN_TTL_MINUTES * 60 * 1000),
      });
    });

    void sendMail(this.resetEmail(user.email, user.displayName ?? user.username, token)).catch((err: unknown) =>
      console.error("Failed to send password reset email:", err),
    );

    return response();
  };

  // POST /auth/reset-password
  // Look the token up by hash. It must be unused and unexpired, and the account still active.
  // In one transaction: claim the token (usedAt NULL -> now, so two concurrent requests
  // can't both use it), set the new password, and revoke every session of the user, so
  // anyone logged in with the old password is signed out everywhere.
  resetPassword = async (req: Request, res: Response): Promise<Response> => {
    const { token, password } = req.body as ResetPasswordDTO;
    const invalid = () => new BadRequestException("This reset link is invalid or has expired");

    const resetToken = await this.resetTokenModel.findOneBy({ tokenHash: hashToken(token) });
    if (!resetToken || resetToken.usedAt || resetToken.expiresAt <= new Date()) throw invalid();

    const user = await this.userModel.findOneBy({ id: resetToken.userId });
    if (!user || user.status !== "active") throw invalid();

    // Hash outside the transaction: scrypt is slow and shouldn't hold row locks.
    const passwordHash = await hashPassword(password);

    await AppDataSource.transaction(async (manager) => {
      const now = new Date();
      const claimed = await manager.update(
        PasswordResetToken,
        { id: resetToken.id, usedAt: IsNull() },
        { usedAt: now },
      );
      if (!claimed.affected) throw invalid();

      await manager.update(User, { id: user.id }, { passwordHash });
      await manager.update(AuthSession, { userId: user.id, revokedAt: IsNull() }, { revokedAt: now });
    });

    return successResponse(res, { message: "Password has been reset. Please log in with your new password" });
  };

  private resetEmail = (to: string, name: string, token: string): MailMessage => {
    const link = `${env.PASSWORD_RESET_URL}?token=${encodeURIComponent(token)}`;
    const safeName = escapeHtml(name);
    return {
      to,
      subject: "Reset your Dawenha password",
      text:
        `Hi ${name},\n\n` +
        `Someone asked to reset the password for your Dawenha account.\n` +
        `Open this link within ${RESET_TOKEN_TTL_MINUTES} minutes to choose a new password:\n\n${link}\n\n` +
        `If it wasn't you, ignore this email; your password won't change.`,
      html:
        `<p>Hi ${safeName},</p>` +
        `<p>Someone asked to reset the password for your Dawenha account.</p>` +
        `<p><a href="${escapeHtml(link)}">Choose a new password</a> (valid for ${RESET_TOKEN_TTL_MINUTES} minutes).</p>` +
        `<p>If it wasn't you, ignore this email; your password won't change.</p>`,
    };
  };
}

const RESET_TOKEN_TTL_MINUTES = 30;

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export default new AuthService();
