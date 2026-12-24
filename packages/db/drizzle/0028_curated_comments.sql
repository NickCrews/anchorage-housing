COMMENT ON VIEW "listing_registration_matches" IS 'One row per listing whose page shows no id on file but whose registration a person or agent found (curated_registration_matches), with who decided and why. A listing that comes to show an id on file leaves the view.';
--> statement-breakpoint
COMMENT ON VIEW "entity_mentions_resolved" IS 'entity_mentions with the entities the decisions in curated_entity_decisions link its evidence key to (entity_ids), and status: linked, conflict, not_an_entity or unlinked.';
--> statement-breakpoint
COMMENT ON VIEW "entities" IS 'One row per entity in curated_entities, with what its linked mentions hold: parcels, living units, homeowner-exempt addresses, listings hosted, owner entities hosted for, registrations, mailing places.';
--> statement-breakpoint
COMMENT ON VIEW "entity_link_proposals" IS 'For each unlinked evidence key, candidate entities and the rule that proposed each, or rule new. Proposals only: nothing is linked until a decision is recorded in curated_entity_decisions.';
--> statement-breakpoint
COMMENT ON VIEW "dwelling_decisions" IS 'The latest decision in curated_dwelling_decisions for each record and dwelling.';
--> statement-breakpoint
COMMENT ON VIEW "dwelling_identities" IS 'Every dwelling id: minted by a rule (dwelling_ids) or created by hand (curated_dwellings), with its street, unit and parcel when made.';
--> statement-breakpoint
COMMENT ON VIEW "listing_lodgings" IS 'One row per listing, active or not, in a hotel, motel, inn, hostel or other lodging. linked_by says why: a decision in curated_lodging_decisions about the listing or its host, or airbnb_type, Airbnb''s own type for a listing that shows no registration. Only a decision gives the lodging''s name, parcel and evidence. A decision that a listing is not in a lodging leaves it out.';
