import { readFileSync } from 'node:fs';
import foods from '../nutrition/src/fixtures/foodCatalog.js';
import { demoExercises, demoPrograms } from '../workout/src/library/demo-content.js';
import { materialize, variantKey } from '../workout/src/library/rules.js';
import { EXERCISES } from '../workout/src/store.js';

const media = JSON.parse(readFileSync(new URL('../workout/src/library/demo-media.json', import.meta.url), 'utf8'));
const exercises = demoExercises(media);
const variants = new Map(exercises.flatMap(exercise => exercise.variants.map(variant => [
  variantKey(exercise.code, variant.code),
  { ...variant, exerciseCode: exercise.code, exerciseName: exercise.name, exerciseActive: exercise.active,
    category: exercise.category, muscles: exercise.muscles, aiAvailable: variant.aiPlanned },
])));
const programs = demoPrograms().map(({ level, goal, content }) => ({ level, goal, content: materialize(content, variants) }));
process.stdout.write(JSON.stringify({ foods, exercises, programs, journalExercises: EXERCISES }));
