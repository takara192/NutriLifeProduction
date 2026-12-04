/** Internal records arriving after an import must also trigger review; never auto-unquarantine. */
export async function quarantineImportedOverlaps(db,userId,workoutId){
 const workout=await db.prepare('SELECT * FROM workouts WHERE id=? AND user_id=? AND deleted_at IS NULL').get(workoutId,userId);if(!workout)return;
 const codes=new Set((await db.prepare('SELECT code_snapshot FROM workout_exercises WHERE workout_id=?').all(workoutId)).map(r=>r.code_snapshot));
 const start=Date.parse(workout.started_at),end=start+workout.duration_seconds*1000;
 const candidates=await db.prepare("SELECT * FROM hc_imports WHERE user_id=? AND status='ELIGIBLE' AND decision IS NULL").all(userId);
 for(const row of candidates){const a=Date.parse(row.started_at),b=Date.parse(row.ended_at);if(codes.has(row.exercise_code)&&Math.max(0,Math.min(end,b)-Math.max(start,a))>=Math.min(end-start,b-a)*.5)await db.prepare("UPDATE hc_imports SET status='POSSIBLE_DUPLICATE',revision=revision+1 WHERE id=?").run(row.id);}
}
