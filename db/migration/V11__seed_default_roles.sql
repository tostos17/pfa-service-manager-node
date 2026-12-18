-- Ensure roles sequence is synced after V1 explicit id insert and seed all required roles
SELECT setval(pg_get_serial_sequence('roles', 'id'), COALESCE((SELECT MAX(id) FROM roles), 1));

INSERT INTO roles (name)
VALUES ('ROLE_ADMIN'),
       ('ROLE_DIRECTOR'),
       ('ROLE_COACH'),
       ('ROLE_PARENT'),
       ('ROLE_PLAYER')
ON CONFLICT (name) DO NOTHING;
