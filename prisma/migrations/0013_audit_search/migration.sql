CREATE INDEX CONCURRENTLY "AuditLog_actorId_at_idx" ON "AuditLog"("actorId", "at");
CREATE INDEX CONCURRENTLY "AuditLog_action_at_idx" ON "AuditLog"("action", "at");
CREATE INDEX CONCURRENTLY "AuditLog_at_id_idx" ON "AuditLog"("at", "id");
