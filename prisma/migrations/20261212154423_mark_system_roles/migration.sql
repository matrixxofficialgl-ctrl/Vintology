-- Built-in roles from src/domain/permissions.ts: editable (staff ones) but never deletable.
UPDATE "roles" SET "isSystem" = true
WHERE "key" IN ('shopper', 'individual_seller', 'vendor', 'service_provider', 'support', 'moderator', 'admin', 'super_admin');
