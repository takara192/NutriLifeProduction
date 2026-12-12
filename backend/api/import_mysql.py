import argparse
import asyncio
from collections import defaultdict
import hashlib
from pathlib import Path

from dotenv import dotenv_values, load_dotenv
import pymysql
from sqlalchemy import inspect, text

from .db import engine


RECIPE_POINTERS = ('publishedVersionId', 'draftVersionId')
MIGRATION_TABLES = {'knex_migrations', 'knex_migrations_lock', 'alembic_version', 'admin_lock'}
CHUNK_SIZE = 250


def sql_name(identifier):
    return '[' + identifier.replace(']', ']]') + ']'


def mysql_name(identifier):
    return '`' + identifier.replace('`', '``') + '`'


def target_metadata(connection):
    inspector = inspect(connection)
    columns = {name: inspector.get_columns(name, schema='dbo') for name in inspector.get_table_names(schema='dbo')}
    dependencies = defaultdict(set)
    for name in columns:
        for fk in inspector.get_foreign_keys(name, schema='dbo'):
            if name == 'Recipes' and fk['referred_table'] == 'RecipeVersions':
                continue
            if fk['referred_table'] != name:
                dependencies[name].add(fk['referred_table'])
    return columns, dependencies


def ordered_tables(tables, dependencies):
    remaining = set(tables)
    while remaining:
        available = sorted(name for name in remaining if not (dependencies[name] & remaining))
        if not available:
            raise RuntimeError(f'Unresolved foreign-key cycle in {sorted(remaining)}')
        yield from available
        remaining.difference_update(available)


def digest_update(total, per_row):
    # Sum row digests so comparison does not depend on either database's collation/order.
    fields = tuple(None if value is None else str(int(value)) if isinstance(value, bool) else str(value) for value in per_row)
    return (total + int.from_bytes(hashlib.sha256(repr(fields).encode('utf-8')).digest())) % (1 << 256)


async def import_snapshot(mysql, target, *, apply):
    source = mysql.cursor()
    source.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    source.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY')
    source.execute('SHOW FULL TABLES WHERE Table_type = \'BASE TABLE\'')
    source_names = {row[0].casefold(): row[0] for row in source.fetchall() if row[0] not in MIGRATION_TABLES}
    columns, dependencies = await target.run_sync(target_metadata)
    names = {name.casefold(): name for name in columns}
    missing = source_names.keys() - names.keys()
    if missing:
        raise RuntimeError(f'Unmapped source tables: {sorted(missing)}')
    pointers = []
    compared = []
    for name in ordered_tables((names[key] for key in source_names), dependencies):
        old_name = source_names[name.casefold()]
        table = f'dbo.{sql_name(name)}'
        source.execute(f'SHOW COLUMNS FROM {mysql_name(old_name)}')
        old_columns = {row[0].casefold(): row[0] for row in source.fetchall()}
        target_columns = [column for column in columns[name] if not column.get('computed')]
        new_names = [column['name'] for column in target_columns]
        computed = {column['name'].casefold() for column in columns[name] if column.get('computed')}
        omitted = old_columns.keys() - {column.casefold() for column in new_names} - computed
        if omitted:
            raise RuntimeError(f'Unmapped source columns in {name}: {sorted(omitted)}')
        shared = [column for column in new_names if column.casefold() in old_columns]
        missing_required = [column['name'] for column in target_columns if column['name'] not in shared
                            and not column['nullable'] and column.get('default') is None and not column.get('identity')]
        if missing_required:
            raise RuntimeError(f'Required target columns missing from {name}: {missing_required}')
        source.execute(f'SELECT COUNT(*) FROM {mysql_name(old_name)}')
        count = source.fetchone()[0]
        if (await target.execute(text(f'SELECT COUNT_BIG(*) FROM {table}'))).scalar_one():
            raise RuntimeError(f'Target table {name} must be empty.')
        print(f'{old_name} → {name}: {count} rows')
        if not apply or not count:
            continue
        fields = ', '.join(map(sql_name, shared))
        parameters = ', '.join(f':v{index}' for index in range(len(shared)))
        insert = text(f'INSERT INTO {table} ({fields}) VALUES ({parameters})')
        identity = any(column.get('identity') and column['name'] in shared for column in target_columns)
        read_fields = ', '.join(mysql_name(old_columns[column.casefold()]) for column in shared)
        digest = 0
        with mysql.cursor(pymysql.cursors.SSCursor) as stream:
            stream.execute(f'SELECT {read_fields} FROM {mysql_name(old_name)}')
            if identity:
                await target.exec_driver_sql(f'SET IDENTITY_INSERT {table} ON')
            try:
                while batch := stream.fetchmany(CHUNK_SIZE):
                    values = []
                    for row in batch:
                        digest = digest_update(digest, row)
                        data = dict(zip(shared, row, strict=True))
                        if name == 'Recipes' and any(data.get(pointer) for pointer in RECIPE_POINTERS):
                            pointers.append({'id': data['id'], **{pointer: data.get(pointer) for pointer in RECIPE_POINTERS}})
                            data.update(dict.fromkeys(RECIPE_POINTERS))
                        values.append({f'v{index}': data[column] for index, column in enumerate(shared)})
                    await target.execute(insert, values)
            finally:
                if identity:
                    await target.exec_driver_sql(f'SET IDENTITY_INSERT {table} OFF')
        compared.append((table, fields, count, digest))
    for start in range(0, len(pointers), CHUNK_SIZE):
        await target.execute(text('UPDATE dbo.Recipes SET publishedVersionId=:publishedVersionId, '
                                  'draftVersionId=:draftVersionId WHERE id=:id'), pointers[start:start + CHUNK_SIZE])
    for table, fields, source_count, source_digest in compared:
        count, digest = 0, 0
        async with target.stream(text(f'SELECT {fields} FROM {table}')) as rows:
            async for row in rows:
                count += 1
                digest = digest_update(digest, row)
        if count != source_count or digest != source_digest:
            raise RuntimeError(f'Row verification failed for {table}. The import will be rolled back.')


async def run(options):
    source = dotenv_values(options.source_env)
    required = ('DB_HOST', 'DB_NAME', 'DB_USER')
    if not all(source.get(key) for key in required):
        raise SystemExit('The source configuration must contain DB_HOST, DB_NAME and DB_USER.')
    if options.target_env:
        load_dotenv(options.target_env)
    ssl = None
    if source.get('DB_SSL', '').lower() in ('1', 'true', 'yes'):
        ssl = {'check_hostname': True}
        if source.get('DB_SSL_CA_FILE'):
            ssl['ca'] = source['DB_SSL_CA_FILE']
    mysql = pymysql.connect(host=source['DB_HOST'], database=source['DB_NAME'], user=source['DB_USER'],
                            password=source.get('DB_PASSWORD', ''), port=int(source.get('DB_PORT', '3306')),
                            ssl=ssl, charset='utf8mb4', autocommit=False, connect_timeout=10)
    database = engine()
    try:
        async with database.begin() as target:
            await import_snapshot(mysql, target, apply=options.apply)
    finally:
        mysql.close()
        await database.dispose()
    print('Imported and verified.' if options.apply else 'Dry run. No rows written.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source-env', type=Path, required=True)
    parser.add_argument('--target-env', type=Path)
    parser.add_argument('--apply', action='store_true')
    asyncio.run(run(parser.parse_args()))


if __name__ == '__main__':
    main()
