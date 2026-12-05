-- Migration 013: Enforce unique WhatsApp phone number IDs

ALTER TABLE whatsapp_config
ADD UNIQUE KEY uq_whatsapp_config_phone_number_id (phone_number_id);
