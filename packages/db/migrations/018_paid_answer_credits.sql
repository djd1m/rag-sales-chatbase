ALTER TABLE account ADD COLUMN answer_entitlement_mode text NOT NULL DEFAULT 'legacy_month'
  CHECK (answer_entitlement_mode IN ('legacy_month', 'paid_credits'));

ALTER TABLE payment_intent
  ADD COLUMN answer_terms_version text NOT NULL DEFAULT 'legacy-calendar-v1',
  ADD COLUMN answer_questions integer,
  ADD COLUMN paid_days integer NOT NULL DEFAULT 30,
  ADD CONSTRAINT payment_intent_answer_terms_check CHECK (
    paid_days = 30 AND (
      (answer_terms_version = 'legacy-calendar-v1' AND answer_questions IS NULL) OR
      (answer_terms_version = 'purchase-credits-v1' AND answer_questions IS NOT NULL AND
        answer_questions = CASE plan WHEN 'nobadge' THEN 3000 WHEN 'studio' THEN 15000 ELSE 0 END)
    )
  );

ALTER TABLE payment DROP CONSTRAINT payment_review_reason_check;
ALTER TABLE payment ADD CONSTRAINT payment_review_reason_check CHECK (review_reason IN (
  'amount_mismatch', 'refund', 'unknown_intent', 'account_erasing', 'plan_conflict', 'binding_conflict', 'entitlement_conflict'
));

CREATE TABLE paid_answer_grant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  intent_id uuid NOT NULL UNIQUE REFERENCES payment_intent(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL UNIQUE REFERENCES payment(id),
  purchased_plan text NOT NULL CHECK (purchased_plan IN ('nobadge', 'studio')),
  terms_version text NOT NULL CHECK (terms_version = 'purchase-credits-v1'),
  granted integer NOT NULL CHECK (granted = CASE purchased_plan WHEN 'nobadge' THEN 3000 WHEN 'studio' THEN 15000 END),
  used integer NOT NULL DEFAULT 0 CHECK (used BETWEEN 0 AND granted),
  available_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > available_at),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX paid_answer_grant_live_account ON paid_answer_grant (account_id, expires_at, created_at, id)
  WHERE revoked_at IS NULL;
