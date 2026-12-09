CREATE TABLE chat_execution_plans (
    session_id VARCHAR(255) NOT NULL REFERENCES agent_sessions(session_id) ON DELETE CASCADE,
    user_id BIGINT NOT NULL REFERENCES users(id),
    version INTEGER NOT NULL CHECK (version > 0),
    state_json JSONB NOT NULL,
    PRIMARY KEY (session_id, version)
);
