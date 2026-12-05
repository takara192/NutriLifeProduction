import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import { poseSignals, WorkoutPoseCounter } from "../../web/src/workout-pose.mjs";

const script = readFileSync(new URL("../../web/src/workout-pose.mjs", import.meta.url), "utf8").replaceAll("export ", "");
const isolatedConstructor = vm.runInNewContext(script + "\nWorkoutPoseCounter");
const ready = { ready: true, down: false, good: false, alignment: true };
const contraction = { ready: false, down: true, good: true, alignment: true };
const byExercise = {
  squat: ["chair", "standard", "jump"], push_up: ["wall", "knees", "standard", "decline"],
  plank: ["knees", "standard"], lunge: ["supported", "reverse", "forward"], glute_bridge: ["double", "single"],
  jumping_jack: ["step", "jump"], mountain_climber: ["slow", "fast"], crunch: ["crunch", "sit_up"],
};
const step = (exerciseCode, variantCode) => ({ exerciseCode, variantCode, snapshot: { cameraAngle: exerciseCode === "jumping_jack" ? "FRONT" : "SIDE",
  measurement: exerciseCode === "plank" ? "SECONDS" : "REPS" } });
const serialize = result => JSON.parse(JSON.stringify(result));
function arm(counter) {
  for (let time = 0; time <= 4000; time += 100) counter.sample(ready, time);
}
function exerciseFixture(Counter, item) {
  const counter = new Counter(item);
  arm(counter);
  if (item.exerciseCode === "plank") {
    for (let time = 4100; time <= 5000; time += 100) counter.sample(ready, time);
    for (let time = 5100; time <= 6000; time += 100) counter.sample({ ...ready, alignment: false }, time);
    for (let time = 6100; time <= 7000; time += 100) counter.sample(null, time);
    return counter.result();
  }
  for (let time = 4100; time <= 4700; time += 100) counter.sample({ ...contraction, alternate: "LEFT", airborne: time === 4700 }, time);
  counter.sample(ready, 4800);
  for (let time = 4900; time <= 5500; time += 100) counter.sample({ ...contraction, good: false, alternate: "RIGHT", airborne: time === 5500 }, time);
  counter.sample(ready, 5600);
  counter.sample(contraction, 5700);
  counter.sample(null, 5900);
  counter.sample(ready, 6100);
  return counter.result();
}
for (const [code, variants] of Object.entries(byExercise)) {
  test(code + " shares counter results with the isolated Android script", () => {
    for (const variant of variants) {
      const item = step(code, variant);
      const web = exerciseFixture(WorkoutPoseCounter, item);
      const android = exerciseFixture(isolatedConstructor, item);
      assert.deepEqual(web, serialize(android));
      if (code === "plank") {
        assert.equal(web.count, 3);
        assert.deepEqual([web.qualified, web.adjust, web.unknown], [1, 1, 1]);
      } else {
        assert.deepEqual([web.count, web.qualified, web.adjust, web.unknown], [2, 1, 1, 0]);
        assert.deepEqual(web.repetitions[1].issues, ["RANGE"]);
      }
    }
  });
}

test("landmarks classify a side-view squat and reject extra people, wrong angle and an obscured joint", () => {
  const person = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  const coords = [[0.5, 0.24], [0.53, 0.34], [0.56, 0.42], [0.5, 0.49], [0.5, 0.65], [0.5, 0.85]];
  const left = [11, 13, 15, 23, 25, 27], right = [12, 14, 16, 24, 26, 28];
  coords.forEach(([x, y], index) => {
    person[left[index]] = { x, y, visibility: 1 };
    person[right[index]] = { x: x + 0.01, y, visibility: 0.9 };
  });
  const item = step("squat", "chair");
  assert.equal(poseSignals(item, [person]).ready, true);
  assert.equal(poseSignals(item, [person, person]), null);
  assert.equal(poseSignals({ ...item, snapshot: { ...item.snapshot, cameraAngle: "FRONT" } }, [person]), null);
  person[25].visibility = person[26].visibility = 0.3;
  assert.equal(poseSignals(item, [person]), null);
});

test("a complete motion can be counted while uncertain posture evidence is kept separate", () => {
  const counter = new WorkoutPoseCounter(step("squat", "standard"));
  arm(counter);
  for (let time = 4100; time <= 4700; time += 100) counter.sample({ ...contraction, qualityObserved: false }, time);
  counter.sample(ready, 4800);
  const result = counter.result();
  assert.deepEqual([result.count, result.qualified, result.adjust, result.unknown], [1, 0, 0, 1]);
  assert.deepEqual(result.repetitions[0].issues, ["VISIBILITY"]);
});
