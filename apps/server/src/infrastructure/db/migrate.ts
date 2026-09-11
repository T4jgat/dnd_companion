import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://dnd:dndpass@localhost:5432/dnd_companion';

export async function runMigrations() {
  console.log('🔄 Running database migrations on:', DATABASE_URL.replace(/:[^:@]+@/, ':****@'));

  const pool = new pg.Pool({ connectionString: DATABASE_URL });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Create extensions
    await client.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

    // 1. campaigns
    await client.query(`
      CREATE TABLE IF NOT EXISTS campaigns (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        name TEXT NOT NULL,
        rules JSONB NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. game_sessions
    await client.query(`
      CREATE TABLE IF NOT EXISTS game_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        join_code TEXT NOT NULL,
        state_version BIGINT NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'LOBBY',
        current_scene TEXT DEFAULT 'Таверна "Зеленый дракон"',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 3. players
    await client.query(`
      CREATE TABLE IF NOT EXISTS players (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        is_gm BOOLEAN NOT NULL DEFAULT FALSE,
        token_hash TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 4. session_participants
    await client.query(`
      CREATE TABLE IF NOT EXISTS session_participants (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        character_id UUID,
        role TEXT NOT NULL DEFAULT 'PLAYER',
        approval_status TEXT NOT NULL DEFAULT 'PENDING',
        session_token_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 5. characters
    await client.query(`
      CREATE TABLE IF NOT EXISTS characters (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        owner_player_id UUID REFERENCES players(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        avatar TEXT,
        current_hp INTEGER NOT NULL,
        max_hp INTEGER NOT NULL,
        temporary_hp INTEGER NOT NULL DEFAULT 0,
        armor_class INTEGER NOT NULL DEFAULT 10,
        level INTEGER NOT NULL DEFAULT 1,
        initiative INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 6. stat_definitions
    await client.query(`
      CREATE TABLE IF NOT EXISTS stat_definitions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        key TEXT NOT NULL,
        display_name TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        visible_to_players BOOLEAN NOT NULL DEFAULT TRUE
      );
    `);

    // 7. character_stats
    await client.query(`
      CREATE TABLE IF NOT EXISTS character_stats (
        character_id UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        definition_id UUID NOT NULL REFERENCES stat_definitions(id) ON DELETE CASCADE,
        value INTEGER NOT NULL,
        modifier INTEGER NOT NULL,
        PRIMARY KEY (character_id, definition_id)
      );
    `);

    // 8. item_templates
    await client.query(`
      CREATE TABLE IF NOT EXISTS item_templates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT,
        category TEXT NOT NULL DEFAULT 'MISC',
        rarity TEXT NOT NULL DEFAULT 'COMMON',
        weight INTEGER NOT NULL DEFAULT 0,
        stackable BOOLEAN NOT NULL DEFAULT TRUE,
        max_stack INTEGER NOT NULL DEFAULT 99,
        consumable BOOLEAN NOT NULL DEFAULT FALSE,
        equippable BOOLEAN NOT NULL DEFAULT FALSE,
        effect JSONB NOT NULL DEFAULT '{"effectType": "NONE", "flatAmount": 0}',
        tags JSONB NOT NULL DEFAULT '[]',
        visible_in_catalog BOOLEAN NOT NULL DEFAULT TRUE,
        master_notes TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE'
      );
    `);

    // 9. item_instances
    await client.query(`
      CREATE TABLE IF NOT EXISTS item_instances (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        template_id UUID NOT NULL REFERENCES item_templates(id) ON DELETE CASCADE,
        owner_character_id UUID NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL DEFAULT 1,
        durability INTEGER,
        charges INTEGER,
        equipped BOOLEAN NOT NULL DEFAULT FALSE,
        custom_name TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 10. enemy_templates
    await client.query(`
      CREATE TABLE IF NOT EXISTS enemy_templates (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        icon TEXT,
        type TEXT NOT NULL DEFAULT 'ENEMY',
        max_hp INTEGER NOT NULL,
        armor_class INTEGER NOT NULL DEFAULT 10,
        stats JSONB NOT NULL DEFAULT '{}',
        attacks JSONB NOT NULL DEFAULT '[]',
        description TEXT NOT NULL DEFAULT '',
        master_notes TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE'
      );
    `);

    // 11. encounter_entities
    await client.query(`
      CREATE TABLE IF NOT EXISTS encounter_entities (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
        template_id UUID NOT NULL REFERENCES enemy_templates(id) ON DELETE CASCADE,
        display_name TEXT NOT NULL,
        current_hp INTEGER NOT NULL,
        temporary_hp INTEGER NOT NULL DEFAULT 0,
        initiative INTEGER NOT NULL DEFAULT 0,
        hp_visibility_mode TEXT NOT NULL DEFAULT 'BAR_ONLY',
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 12. game_actions
    await client.query(`
      CREATE TABLE IF NOT EXISTS game_actions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
        client_command_id UUID NOT NULL,
        actor_entity_id UUID NOT NULL,
        action_type TEXT NOT NULL,
        target_entity_id UUID,
        roll JSONB,
        modifier_keys JSONB,
        result JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 13. game_events
    await client.query(`
      CREATE TABLE IF NOT EXISTS game_events (
        id BIGSERIAL PRIMARY KEY,
        session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
        game_action_id UUID REFERENCES game_actions(id) ON DELETE SET NULL,
        author_name TEXT NOT NULL,
        type TEXT NOT NULL,
        description TEXT NOT NULL,
        change_set JSONB NOT NULL DEFAULT '{}',
        inverse_set JSONB NOT NULL DEFAULT '{}',
        reversible BOOLEAN NOT NULL DEFAULT TRUE,
        state_version BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 14. bootstrap_secrets
    await client.query(`
      CREATE TABLE IF NOT EXISTS bootstrap_secrets (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        code_hash TEXT NOT NULL,
        claimed BOOLEAN NOT NULL DEFAULT FALSE,
        claimed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 15. Host-initiated GM recovery. Recovery codes are one-time and only
    // their SHA-256 hash is persisted.
    await client.query(`
      CREATE TABLE IF NOT EXISTS gm_recovery_secrets (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL UNIQUE,
        claimed BOOLEAN NOT NULL DEFAULT FALSE,
        claimed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Repair databases created by the original migration. PostgreSQL folds the
    // unquoted `displayName` identifier to `displayname`, while Drizzle uses
    // `display_name`.
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'encounter_entities'
            AND column_name = 'displayname'
        ) AND NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'encounter_entities'
            AND column_name = 'display_name'
        ) THEN
          ALTER TABLE encounter_entities RENAME COLUMN displayname TO display_name;
        END IF;
      END $$;
    `);

    // Integrity rules are deliberately enforced in PostgreSQL as a second line
    // of defence. The guards keep this migration idempotent for existing installs.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'game_sessions_join_code_unique') THEN
          ALTER TABLE game_sessions ADD CONSTRAINT game_sessions_join_code_unique UNIQUE (join_code);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'players_token_hash_unique') THEN
          ALTER TABLE players ADD CONSTRAINT players_token_hash_unique UNIQUE (token_hash);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_token_hash_unique') THEN
          ALTER TABLE session_participants ADD CONSTRAINT participants_token_hash_unique UNIQUE (session_token_hash);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_player_session_unique') THEN
          ALTER TABLE session_participants ADD CONSTRAINT participants_player_session_unique UNIQUE (session_id, player_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'participants_character_fk') THEN
          ALTER TABLE session_participants
            ADD CONSTRAINT participants_character_fk FOREIGN KEY (character_id)
            REFERENCES characters(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stat_definitions_campaign_key_unique') THEN
          ALTER TABLE stat_definitions ADD CONSTRAINT stat_definitions_campaign_key_unique UNIQUE (campaign_id, key);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'game_actions_command_unique') THEN
          ALTER TABLE game_actions ADD CONSTRAINT game_actions_command_unique UNIQUE (session_id, client_command_id);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'characters_hp_valid') THEN
          ALTER TABLE characters ADD CONSTRAINT characters_hp_valid
            CHECK (max_hp > 0 AND current_hp >= 0 AND current_hp <= max_hp AND temporary_hp >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_templates_stack_valid') THEN
          ALTER TABLE item_templates ADD CONSTRAINT item_templates_stack_valid
            CHECK (max_stack >= 1 AND (stackable OR max_stack = 1));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_instances_quantity_valid') THEN
          ALTER TABLE item_instances ADD CONSTRAINT item_instances_quantity_valid
            CHECK ((status = 'ACTIVE' AND quantity > 0) OR (status IN ('CONSUMED', 'REMOVED') AND quantity >= 0));
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enemy_templates_hp_valid') THEN
          ALTER TABLE enemy_templates ADD CONSTRAINT enemy_templates_hp_valid CHECK (max_hp > 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'encounter_entities_hp_valid') THEN
          ALTER TABLE encounter_entities ADD CONSTRAINT encounter_entities_hp_valid
            CHECK (current_hp >= 0 AND temporary_hp >= 0);
        END IF;
      END $$;
    `);

    await client.query(`CREATE INDEX IF NOT EXISTS game_events_session_id_id_idx ON game_events (session_id, id DESC);`);
    await client.query(`CREATE INDEX IF NOT EXISTS encounter_entities_session_id_idx ON encounter_entities (session_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS item_instances_owner_character_id_idx ON item_instances (owner_character_id);`);

    await client.query('COMMIT');
    console.log('✅ All migrations applied successfully.');
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('❌ Migration failed:', e);
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1]?.endsWith('migrate.ts') || process.argv[1]?.endsWith('migrate.js')) {
  runMigrations().catch(() => process.exit(1));
}
