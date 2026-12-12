import argparse
import asyncio
import json
import os
from pathlib import Path
import subprocess
from uuid import uuid4

from dotenv import load_dotenv

from .db import db_context, engine


def json_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


async def seed_foods(db, foods):
    count = 0
    for food in foods:
        if await db.scalar('SELECT 1 FROM dbo.foods WHERE owner_id IS NULL AND name=:name', {'name': food['name']}):
            continue
        identifier = await db.scalar('''INSERT INTO dbo.foods (name,category,calories,protein,carbs,fat)
            OUTPUT INSERTED.id VALUES (:name,:category,:calories,:protein,:carbs,:fat)''',
            {key: food[key] for key in ('name', 'category', 'calories', 'protein', 'carbs', 'fat')})
        await db.execute('INSERT INTO dbo.food_servings (food_id,name,grams) VALUES (:food,:name,:grams)',
                         [{'food': identifier, **serving} for serving in food['servings']])
        count += 1
    return count


async def seed_exercises(db, exercises):
    count = 0
    for exercise in exercises:
        if await db.scalar('SELECT 1 FROM dbo.workout_catalog_exercises WHERE code=:code', {'code': exercise['code']}):
            continue
        await db.execute('''INSERT INTO dbo.workout_catalog_exercises (code,name,category,muscles,active,revision)
            VALUES (:code,:name,:category,:muscles,:active,1)''',
            {key: exercise[key] for key in ('code', 'name', 'category', 'muscles', 'active')})
        for variant in exercise['variants']:
            columns = ('code', 'name', 'difficulty', 'active', 'measurement')
            await db.execute('''INSERT INTO dbo.workout_catalog_variants (exercise_code,code,name,difficulty,active,measurement,details)
                VALUES (:exercise,:code,:name,:difficulty,:active,:measurement,:details)''',
                {'exercise': exercise['code'], **{column: variant[column] for column in columns},
                 'details': json_text({key: value for key, value in variant.items() if key not in columns})})
        count += 1
    return count


async def seed_journal_exercises(db, exercises):
    for position, (code, name, mode, instructions) in enumerate(exercises):
        await db.execute('''INSERT INTO dbo.exercise_types (id,code,name,measurement_mode,instructions,display_order)
            SELECT :code,:code,:name,:mode,:instructions,:position WHERE NOT EXISTS
            (SELECT 1 FROM dbo.exercise_types WHERE id=:code OR code=:code)''',
            {'code': code, 'name': name, 'mode': mode, 'instructions': instructions, 'position': position})


async def seed_session(db, program_id, week, track, position, session):
    identifier = str(uuid4())
    await db.execute('''INSERT INTO dbo.workout_program_sessions (id,program_id,version,week_no,track,[position],title,minutes)
        VALUES (:id,:program,1,:week,:track,:position,:title,:minutes)''',
        {'id': identifier, 'program': program_id, 'week': week, 'track': track, 'position': position,
         'title': session['title'], 'minutes': session['minutes']})
    items = [{'id': identifier, 'format': size.upper(), 'position': index, 'exercise': item['exerciseCode'],
              'variant': item['variantCode'], 'sets': item['sets'], 'target': item['target'], 'rest': item['restSeconds'],
              'snapshot': json_text(item['snapshot'])}
             for size in ('full', 'short') for index, item in enumerate(session[size], 1)]
    await db.execute('''INSERT INTO dbo.workout_program_items
        (session_id,format,[position],exercise_code,variant_code,sets,target,rest_seconds,snapshot)
        VALUES (:id,:format,:position,:exercise,:variant,:sets,:target,:rest,:snapshot)''', items)


async def seed_programs(db, programs):
    count = 0
    for program in programs:
        grouping = {'level': program['level'], 'goal': program['goal']}
        if await db.scalar('SELECT 1 FROM dbo.workout_programs WHERE level=:level AND goal=:goal', grouping):
            continue
        identifier = str(uuid4())
        content = program['content']
        await db.execute('''INSERT INTO dbo.workout_programs (id,level,goal,current_version)
            VALUES (:id,:level,:goal,1)''', {'id': identifier, **grouping})
        await db.execute('''INSERT INTO dbo.workout_program_versions (program_id,version,revision,title,editor_id,published_at)
            VALUES (:id,1,1,:title,'seed-workout',SYSUTCDATETIME())''', {'id': identifier, 'title': content['title']})
        for week, sessions in enumerate(content['weeks'], 1):
            await db.execute('INSERT INTO dbo.workout_program_weeks (program_id,version,week_no) VALUES (:id,1,:week)',
                             {'id': identifier, 'week': week})
            for key, track in (('fullBody', 'FULL_BODY'), ('split', 'SPLIT')):
                for position, session in enumerate(sessions[key], 1):
                    await seed_session(db, identifier, week, track, position, session)
        await seed_session(db, identifier, len(content['weeks']), 'ASSESSMENT', 1, content['assessment'])
        count += 1
    return count


async def seed(data):
    try:
        async with db_context() as db:
            if await db.scalar('SELECT id FROM dbo.admin_lock WITH (UPDLOCK,HOLDLOCK) WHERE id=1') != 1:
                raise RuntimeError('Run the SQL Server migrations before seeding.')
            await seed_journal_exercises(db, data['journalExercises'])
            print('Demo rows added:', {'foods': await seed_foods(db, data['foods']),
                                       'exercises': await seed_exercises(db, data['exercises']),
                                       'programs': await seed_programs(db, data['programs'])})
    finally:
        await engine().dispose()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--env-file', type=Path)
    options = parser.parse_args()
    if options.env_file:
        load_dotenv(options.env_file)
    if os.getenv('NUTRIMATE_ENV') not in ('development', 'test'):
        parser.error('Set NUTRIMATE_ENV=development or test to seed demo data.')
    exporter = Path(__file__).resolve().parents[1] / 'scripts' / 'export-demo-catalog.mjs'
    data = json.loads(subprocess.check_output(['node', str(exporter)], encoding='utf-8'))
    asyncio.run(seed(data))


if __name__ == '__main__':
    main()
