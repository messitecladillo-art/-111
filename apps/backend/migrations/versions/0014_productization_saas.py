"""Productization SaaS tables: team credit wallets, redeem codes, ledger entries, advisor section comments, and fieldwork anti-spam telemetry."""

from alembic import op

revision = "0014_productization_saas"
down_revision = "0013_memory_recalled_event"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE team_credit_wallets (
      team_id VARCHAR(36) PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
      plan_tier VARCHAR(24) NOT NULL DEFAULT 'campus_trial' CHECK(plan_tier IN ('campus_trial','season_pass','pro_byok')),
      balance_credits INTEGER NOT NULL DEFAULT 200 CHECK(balance_credits >= 0),
      reserved_credits INTEGER NOT NULL DEFAULT 0 CHECK(reserved_credits >= 0),
      updated_at TIMESTAMPTZ NOT NULL
    )""")

    op.execute("""CREATE TABLE credit_redeem_codes (
      id VARCHAR(36) PRIMARY KEY,
      code_hash VARCHAR(64) NOT NULL UNIQUE,
      label VARCHAR(80) NOT NULL,
      plan_tier VARCHAR(24) NOT NULL DEFAULT 'season_pass' CHECK(plan_tier IN ('campus_trial','season_pass','pro_byok')),
      credits_amount INTEGER NOT NULL CHECK(credits_amount BETWEEN 1 AND 1000000),
      max_uses INTEGER NOT NULL DEFAULT 1 CHECK(max_uses BETWEEN 1 AND 10000),
      uses INTEGER NOT NULL DEFAULT 0 CHECK(uses >= 0 AND uses <= max_uses),
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      created_by VARCHAR(36) REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL
    )""")
    op.execute("CREATE INDEX ix_credit_redeem_codes_created_by ON credit_redeem_codes(created_by)")

    op.execute("""CREATE TABLE credit_ledger_entries (
      id VARCHAR(36) PRIMARY KEY,
      team_id VARCHAR(36) NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      user_id VARCHAR(36) NOT NULL REFERENCES users(id),
      idempotency_key VARCHAR(64) NOT NULL,
      kind VARCHAR(24) NOT NULL CHECK(kind IN ('grant','redeem','reserve','settle','refund')),
      delta_credits INTEGER NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK(prompt_tokens >= 0),
      completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK(completion_tokens >= 0),
      model_id VARCHAR(80) NOT NULL DEFAULT '',
      note VARCHAR(240) NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL,
      UNIQUE(team_id, idempotency_key)
    )""")
    op.execute("CREATE INDEX ix_credit_ledger_entries_team_id ON credit_ledger_entries(team_id)")

    op.execute("""CREATE TABLE section_comments (
      id VARCHAR(36) PRIMARY KEY,
      project_id VARCHAR(36) NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id VARCHAR(36) NOT NULL REFERENCES users(id),
      section_id VARCHAR(80) NOT NULL,
      body VARCHAR(2000) NOT NULL,
      resolved BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL
    )""")
    op.execute("CREATE INDEX ix_section_comments_project_id ON section_comments(project_id)")
    op.execute("CREATE INDEX ix_section_comments_section_id ON section_comments(section_id)")

    op.execute("ALTER TABLE survey_releases ADD COLUMN max_responses INTEGER NOT NULL DEFAULT 5000 CHECK(max_responses BETWEEN 1 AND 5000)")
    op.execute("ALTER TABLE survey_releases ADD COLUMN per_ip_limit INTEGER NOT NULL DEFAULT 10 CHECK(per_ip_limit BETWEEN 1 AND 5000)")
    op.execute("ALTER TABLE survey_releases ADD COLUMN quota_rules JSONB NOT NULL DEFAULT '[]'::jsonb")

    op.execute("ALTER TABLE survey_responses ADD COLUMN duration_ms INTEGER CHECK(duration_ms IS NULL OR (duration_ms >= 0 AND duration_ms <= 86400000))")
    op.execute("ALTER TABLE survey_responses ADD COLUMN ip_hmac VARCHAR(64) NOT NULL DEFAULT ''")
    op.execute("ALTER TABLE survey_responses ADD COLUMN attention_passed BOOLEAN")
    op.execute("CREATE INDEX ix_survey_responses_release_ip_hmac ON survey_responses(release_id, ip_hmac)")

    team_member = "EXISTS(SELECT 1 FROM memberships m WHERE m.team_id=team_credit_wallets.team_id AND m.user_id=current_setting('evix.user_id',true))"
    op.execute("ALTER TABLE team_credit_wallets ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE team_credit_wallets FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY wallet_read ON team_credit_wallets FOR SELECT USING ({team_member})")
    op.execute(f"CREATE POLICY wallet_insert ON team_credit_wallets FOR INSERT WITH CHECK ({team_member})")
    op.execute(f"CREATE POLICY wallet_update ON team_credit_wallets FOR UPDATE USING ({team_member}) WITH CHECK ({team_member})")

    op.execute("ALTER TABLE credit_redeem_codes ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE credit_redeem_codes FORCE ROW LEVEL SECURITY")
    op.execute("CREATE POLICY redeem_code_read ON credit_redeem_codes FOR SELECT USING (COALESCE(current_setting('evix.user_id',true),'') <> '' OR created_by IS NULL)")
    op.execute("CREATE POLICY redeem_code_insert ON credit_redeem_codes FOR INSERT WITH CHECK (created_by IS NULL OR created_by=current_setting('evix.user_id',true))")
    op.execute("CREATE POLICY redeem_code_update ON credit_redeem_codes FOR UPDATE USING (COALESCE(current_setting('evix.user_id',true),'') <> '') WITH CHECK (COALESCE(current_setting('evix.user_id',true),'') <> '')")

    ledger_member = "EXISTS(SELECT 1 FROM memberships m WHERE m.team_id=credit_ledger_entries.team_id AND m.user_id=current_setting('evix.user_id',true))"
    own_user = "user_id=current_setting('evix.user_id',true)"
    op.execute("ALTER TABLE credit_ledger_entries ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE credit_ledger_entries FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY ledger_read ON credit_ledger_entries FOR SELECT USING ({ledger_member})")
    op.execute(f"CREATE POLICY ledger_insert ON credit_ledger_entries FOR INSERT WITH CHECK ({ledger_member} AND {own_user})")

    comment_member = (
        "EXISTS(SELECT 1 FROM projects p JOIN memberships m ON m.team_id=p.team_id "
        "WHERE p.id=section_comments.project_id AND m.user_id=current_setting('evix.user_id',true))"
    )
    comment_annotator = (
        "EXISTS(SELECT 1 FROM projects p JOIN memberships m ON m.team_id=p.team_id "
        "WHERE p.id=section_comments.project_id AND m.user_id=current_setting('evix.user_id',true) "
        "AND m.role IN ('owner','editor','reviewer','advisor'))"
    )
    op.execute("ALTER TABLE section_comments ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE section_comments FORCE ROW LEVEL SECURITY")
    op.execute(f"CREATE POLICY comment_read ON section_comments FOR SELECT USING ({comment_member})")
    op.execute(f"CREATE POLICY comment_insert ON section_comments FOR INSERT WITH CHECK ({comment_annotator} AND {own_user})")
    op.execute(f"CREATE POLICY comment_update ON section_comments FOR UPDATE USING ({comment_annotator}) WITH CHECK ({comment_annotator})")

    op.execute(
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'evix_app') THEN "
        "GRANT SELECT, INSERT, UPDATE, DELETE ON team_credit_wallets, credit_redeem_codes, credit_ledger_entries, section_comments TO evix_app; "
        "END IF; END $$;"
    )


def downgrade():
    raise RuntimeError("Destructive downgrade disabled; restore a verified backup")
