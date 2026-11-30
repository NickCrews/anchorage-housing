-- anchorage-property's `property_type` becomes `parcel_type`: the parcel's
-- appraisal grouping ('RESIDENTIAL', 'CONDO', ...), named like the other
-- source classifications (`listing_type`, `license_type`). A column rename,
-- so the rows are untouched and the column keeps its position, which
-- `appendRows` depends on.
ALTER TABLE "property_parcels" RENAME COLUMN "property_type" TO "parcel_type";
