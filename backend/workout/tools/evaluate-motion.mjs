import {readFileSync} from 'node:fs';
import {evaluateMotionTrials} from '../src/motion-evaluation.js';
const path=process.argv[2];
if(!path){console.error('Usage: node tools/evaluate-motion.mjs <manually-labeled-trials.json>');process.exitCode=1;}
else {try {const input=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''));console.log(JSON.stringify(evaluateMotionTrials(input.trials),null,2));}catch(error){console.error(error.message);process.exitCode=1;}}
