CREATE TYPE expense_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE academy_expenses (
                                  id BIGSERIAL PRIMARY KEY,
                                  title VARCHAR(150) NOT NULL,
                                  description TEXT,
                                  amount NUMERIC(12, 2) NOT NULL,
                                  category VARCHAR(50) NOT NULL, -- e.g., 'EQUIPMENT', 'FACILITY_MAINTENANCE', 'LOGISTICS', 'SALARIES'
                                  expense_date DATE NOT NULL,
                                  status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
                                  receipt_url VARCHAR(500),
                                  term_id BIGINT NOT NULL,
                                  recorded_by_admin_id BIGINT NOT NULL,
                                  approved_by_admin_id BIGINT,
                                  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                                  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,

                                  CONSTRAINT fk_expenses_term FOREIGN KEY (term_id) REFERENCES terms(id) ON DELETE RESTRICT,
                                  CONSTRAINT fk_expenses_recorder FOREIGN KEY (recorded_by_admin_id) REFERENCES users(id),
                                  CONSTRAINT fk_expenses_approver FOREIGN KEY (approved_by_admin_id) REFERENCES users(id)
);

CREATE INDEX idx_expenses_term ON academy_expenses(term_id);
CREATE INDEX idx_expenses_status ON academy_expenses(status);
CREATE INDEX idx_expenses_date ON academy_expenses(expense_date);
