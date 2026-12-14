-- Prototype A: owners of record, normalized, as one owner per normalized name,
-- and owner groups joined by shared mailing address.
CREATE OR REPLACE TEMP MACRO norm_addr(a) AS
  trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    upper(a), '[.,#]', ' ', 'g'),
    '\bAVENUE\b', 'AVE', 'g'), '\bSTREET\b', 'ST', 'g'), '\bDRIVE\b', 'DR', 'g'),
    '\bROAD\b', 'RD', 'g'), '\bCIRCLE\b', 'CIR', 'g'), '\b(SUITE|STE|UNIT|APT)\b', '', 'g'),
    '\s+', ' ', 'g'));

CREATE OR REPLACE TEMP TABLE owner_records AS
SELECT
  parcel_id, parcel_address, parcel_type, total_living_units, centroid_lat, centroid_lon,
  owner_name, owner_address, owner_city, owner_state, owner_zip, exemption_types_all,
  -- care-of agent: the text after '%'
  nullif(trim(regexp_extract(regexp_replace(owner_name, '\d+\s*%\s*(EACH|EA)?', '', 'g'), '%\s*(.*)$', 1)), '') AS care_of,
  -- private mailbox number, often written into the name
  nullif(regexp_extract(owner_name, '\bPMB\s*(\S+)', 1), '') AS pmb,
  -- name key: drop care-of, PMB, (TOD), percentages, 'THE', punctuation
  trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(upper(owner_name), '\d+\s*%\s*(EACH|EA)?', '', 'g'), '%.*$', ''), '\bPMB\s*\S+', ''), '\(TOD\)|\bTHE\b', '', 'g'),
    '[^A-Z0-9& ]', ' ', 'g'), '\s+', ' ', 'g')) AS name_key,
  norm_addr(owner_address) || '|' || left(owner_zip, 5)
    || coalesce('|PMB' || nullif(regexp_extract(owner_name, '\bPMB\s*(\S+)', 1), ''), '') AS mail_key,
  coalesce(exemption_types_all ILIKE '%PRIMARY RES%', false) AS has_homeowner_exemption
FROM property_parcels
WHERE owner_name IS NOT NULL AND owner_name <> 'PROPERTY OWNER OF RECORD';
