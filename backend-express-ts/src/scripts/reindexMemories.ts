/**
 * Sends every memory that isn't deleted to the AI service, so semantic search can find
 * memories saved before the AI was connected (e.g. seed data). Safe to run again:
 * the AI service overwrites a memory's previous entry.
 *
 *   npm run ai:reindex                  all users
 *   npm run ai:reindex -- <userId>      one user's memories
 *
 * Needs the same .env as the server (DB_* and AI_SERVICE_URL / AI_INTERNAL_KEY)
 * and the AI service running.
 */
import { AppDataSource } from "../DB/DBconnection";
import { Memory } from "../DB/models";
import { indexMemoryInAi } from "../modules/memories/memory.ai";
import { aiKey, aiUrl } from "../utils/ai/aiClient";

const main = async (): Promise<void> => {
  if (!aiKey()) throw new Error("AI_INTERNAL_KEY is empty in .env");
  const userId = process.argv[2];

  await AppDataSource.initialize();
  const rows = await AppDataSource.getRepository(Memory).find({
    select: { id: true },
    where: userId ? { userId } : {},
    order: { createdAt: "ASC" },
  });
  console.log(`Indexing ${rows.length} memories in ${aiUrl()} ...`);

  // indexMemoryInAi logs failures itself and never throws.
  for (const [i, { id }] of rows.entries()) {
    await indexMemoryInAi(id);
    if ((i + 1) % 25 === 0 || i + 1 === rows.length) console.log(`  ${i + 1}/${rows.length}`);
  }
  await AppDataSource.destroy();
  console.log("Done");
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
