import { access, readFile } from "node:fs/promises";
import { openWorkoutDatabase } from "../database.js";
import { workoutV2Repository } from "./repository.js";
import { demoExercises, demoPrograms } from "./demo-content.js";

if (!["development", "test"].includes(process.env.NODE_ENV)) {
  throw new Error("Seed Vận động v2 chỉ dùng với NODE_ENV=development hoặc test.");
}

const media = JSON.parse(await readFile(new URL("./demo-media.json", import.meta.url), "utf8"));
const exercises = demoExercises(media);
const programs = demoPrograms();
const assets = new Set(Object.values(media).flatMap(item => item.clip ? [item.clip] : []));
const directory = new URL("../../../../frontend/web/public/workout-v2-media/", import.meta.url);
await Promise.all([...assets].map(name => access(new URL(name, directory))));

const db = openWorkoutDatabase();
const store = workoutV2Repository(db);
try {
  const added = await db.write("workout-v2-content", async () => {
    const counts = { exercises: 0, programs: 0 };
    const known = new Set((await store.exercises(true)).map(exercise => exercise.code));
    for (const exercise of exercises) {
      if (known.has(exercise.code)) continue;
      await store.saveExercise(exercise, null);
      counts.exercises++;
    }

    const existing = new Set((await store.programs()).map(program => program.level + "/" + program.goal));
    for (const { level, goal, content } of programs) {
      if (existing.has(level + "/" + goal)) continue;
      const draft = await store.openDraft({ level, goal }, "seed-workout-v2");
      const saved = await store.updateDraft(draft.id, draft.version, draft.revision, content, "seed-workout-v2");
      await store.publish(draft.id, draft.version, saved.revision, "seed-workout-v2");
      counts.programs++;
    }
    return counts;
  });
  console.log("Seed Vận động v2:", { added, exerciseDefinitions: exercises.length, programDefinitions: programs.length, clips: assets.size });
} finally {
  await db.close();
}
