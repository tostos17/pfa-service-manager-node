-- =============================================================================
-- Migration: V15__backfill_active_term_tuition_invoices.sql
-- Generates missing active-term TUITION invoices (with centre fee and account
-- percentage discount applied) for active players registered mid-term.
-- =============================================================================

INSERT INTO invoices (
    account_player_id,
    term_id,
    centre_id,
    gross_amount,
    discount_percent,
    discount_amount,
    total_amount,
    amount_due,
    category,
    description,
    status,
    created_at
)
SELECT
    a.id AS account_player_id,
    t.id AS term_id,
    c.id AS centre_id,
    c.default_tuition_fee AS gross_amount,
    CASE WHEN a.discounted = TRUE AND a.percent_discount > 0 THEN a.percent_discount ELSE 0 END AS discount_percent,
    CASE
        WHEN a.discounted = TRUE AND a.percent_discount > 0
            THEN ROUND((c.default_tuition_fee * (a.percent_discount / 100.0))::numeric, 2)
        ELSE 0.00
    END AS discount_amount,
    CASE
        WHEN a.discounted = TRUE AND a.percent_discount > 0
            THEN ROUND((c.default_tuition_fee - (c.default_tuition_fee * (a.percent_discount / 100.0)))::numeric, 2)
        ELSE c.default_tuition_fee
    END AS total_amount,
    CASE
        WHEN a.discounted = TRUE AND a.percent_discount > 0
            THEN ROUND((c.default_tuition_fee - (c.default_tuition_fee * (a.percent_discount / 100.0)))::numeric, 2)
        ELSE c.default_tuition_fee
    END AS amount_due,
    'TUITION' AS category,
    'Tuition fees allocation for ' || t.name || ' (' || c.name || ')' AS description,
    'UNSETTLED' AS status,
    NOW() AS created_at
FROM player_profiles pp
JOIN players p ON p.id = pp.player_id
JOIN accounts a ON a.id = p.id
JOIN centres c ON c.id = p.centre_id
JOIN terms t ON t.is_current_active = TRUE
WHERE pp.active = TRUE
  AND a.status = TRUE
  AND c.default_tuition_fee > 0
  AND NOT EXISTS (
      SELECT 1
      FROM invoices inv
      WHERE inv.account_player_id = a.id
        AND inv.term_id = t.id
        AND UPPER(inv.category) = 'TUITION'
  );
