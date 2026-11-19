CREATE TABLE building (
    id      BIGSERIAL PRIMARY KEY,
    code    VARCHAR(10)  NOT NULL UNIQUE,
    name    VARCHAR(100) NOT NULL,
    address TEXT
);

CREATE TABLE floor (
    id           BIGSERIAL PRIMARY KEY,
    building_id  BIGINT NOT NULL REFERENCES building(id),
    code         VARCHAR(10) NOT NULL,
    level_number INT NOT NULL,
    label        VARCHAR(50) NOT NULL,
    UNIQUE (building_id, level_number),
    UNIQUE (building_id, code)
);

CREATE TABLE room (
    id          BIGSERIAL PRIMARY KEY,
    floor_id    BIGINT NOT NULL REFERENCES floor(id),
    room_code   VARCHAR(20)  NOT NULL,
    name        VARCHAR(100) NOT NULL,
    description TEXT,
    UNIQUE (floor_id, room_code)
);

CREATE TABLE sensor_type (
    id          BIGSERIAL PRIMARY KEY,
    code        VARCHAR(20)  NOT NULL UNIQUE,
    label       VARCHAR(100) NOT NULL,
    unit        VARCHAR(20),
    description TEXT
);

CREATE TABLE company (
    id            BIGSERIAL PRIMARY KEY,
    name          VARCHAR(100) NOT NULL UNIQUE,
    contact_email VARCHAR(150),
    phone         VARCHAR(30)
);

CREATE TABLE sensor (
    id                   BIGSERIAL PRIMARY KEY,
    external_id          VARCHAR(50)  NOT NULL UNIQUE,
    name                 VARCHAR(150) NOT NULL,
    type_id              BIGINT NOT NULL REFERENCES sensor_type(id),
    room_id              BIGINT NOT NULL REFERENCES room(id),
    company_id           BIGINT REFERENCES company(id),
    model                VARCHAR(100),
    serial_number        VARCHAR(100),
    installed_at         DATE,
    admin_status         VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (admin_status IN ('active', 'disabled', 'maintenance')),
    communication_status VARCHAR(20) NOT NULL DEFAULT 'unknown'
        CHECK (communication_status IN ('online', 'offline', 'unknown')),
    last_seen            TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE sensor_threshold (
    id        BIGSERIAL PRIMARY KEY,
    sensor_id BIGINT NOT NULL REFERENCES sensor(id),
    metric    VARCHAR(50) NOT NULL,
    min_value DOUBLE PRECISION,
    max_value DOUBLE PRECISION,
    UNIQUE (sensor_id, metric),
    CHECK (min_value IS NULL OR max_value IS NULL OR min_value < max_value)
);

CREATE TABLE sensor_status_event (
    id          BIGSERIAL PRIMARY KEY,
    sensor_id   BIGINT NOT NULL REFERENCES sensor(id),
    status      VARCHAR(20) NOT NULL CHECK (status IN ('online', 'offline', 'unknown')),
    observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    source      VARCHAR(50)
);

CREATE TABLE app_user (
    id            BIGSERIAL PRIMARY KEY,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          VARCHAR(20) NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin', 'viewer')),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sensor_room    ON sensor(room_id);
CREATE INDEX idx_sensor_type    ON sensor(type_id);
CREATE INDEX idx_sensor_company ON sensor(company_id);
CREATE INDEX idx_status_event   ON sensor_status_event(sensor_id, observed_at DESC);
