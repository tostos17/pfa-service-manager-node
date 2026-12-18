CREATE TABLE directors (
                           id BIGINT PRIMARY KEY,
                           first_name VARCHAR(50) NOT NULL,
                           last_name VARCHAR(50) NOT NULL,
                           email VARCHAR(100) NOT NULL UNIQUE,
                           employee_id VARCHAR(30) NOT NULL UNIQUE,

                           -- Constraint ensuring the ID matches the primary key of the users table
                           CONSTRAINT fk_directors_user FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE
);
