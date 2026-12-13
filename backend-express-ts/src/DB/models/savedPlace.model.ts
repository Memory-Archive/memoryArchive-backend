import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from "typeorm";
import type { SavedPlaceStatus } from "../../common/enums";
import { User } from "./user.model";
import { Place } from "./place.model";
import { MediaAsset } from "./mediaAsset.model";

/** A user's "want to go" / "been there" bookmark for a place. */
@Entity({ name: "saved_places" })
@Index("saved_places_user_place_key", ["userId", "placeId"], { unique: true })
export class SavedPlace {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ name: "user_id", type: "char", length: 36 })
  userId!: string;

  @Column({ name: "place_id", type: "char", length: 36 })
  placeId!: string;

  @Column({ type: "varchar", length: 2000, nullable: true })
  notes!: string | null;

  /** "YYYY-MM-DD" */
  @Column({ name: "target_date", type: "date", nullable: true })
  targetDate!: string | null;

  @Column({ type: "varchar", length: 20, default: "planned" })
  status!: SavedPlaceStatus;

  @Column({ name: "is_favourite", type: "boolean", default: false })
  isFavourite!: boolean;

  /** Free-text neighbourhood / district, e.g. "Zamalek". */
  @Column({ type: "varchar", length: 120, nullable: true })
  area!: string | null;

  /** A memory photo chosen as the card photo. Cleared by the DB if that photo is deleted. */
  @Column({ name: "cover_media_id", type: "char", length: 36, nullable: true })
  coverMediaId!: string | null;

  /**
   * Cover photo uploaded for this saved place (PUT /saved-places/:id/cover), relative to
   * the uploads folder, e.g. "saved-places/<uuid>.jpg". Never sent to clients: they get `coverUrl`.
   */
  @Column({ name: "cover_path", type: "varchar", length: 255, nullable: true })
  coverPath!: string | null;

  @CreateDateColumn({ name: "created_at", type: "datetime" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "datetime" })
  updatedAt!: Date;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user!: Relation<User>;

  @ManyToOne(() => Place, { onDelete: "RESTRICT" })
  @JoinColumn({ name: "place_id" })
  place!: Relation<Place>;

  @ManyToOne(() => MediaAsset, { onDelete: "SET NULL", nullable: true })
  @JoinColumn({ name: "cover_media_id" })
  coverMedia!: Relation<MediaAsset> | null;
}
