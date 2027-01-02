# Facebook terms

The words for what is read from Facebook housing posts. They extend the
repo's [TERMINOLOGY.md](../../docs/TERMINOLOGY.md), in the same format: an
`_Avoid_` list names words that are wrong, not synonyms. The Facebook
import and the price model use them too.

**Offer**:
One thing a Facebook post offers or asks for, keyed by
(`post_occurrence_id`, `offer_index`). Its `offer_kind` is `for_rent` (a
whole dwelling), `room_for_rent`, `for_sale`, `wanted_to_rent` or
`wanted_to_buy`; the first three are advertisements. Its `building_kind`
is our grouping of the post's words (`house`, `apartment`, `condo`, ...),
a `_kind` because no source gives it, unlike Airbnb's building type. Not a
dwelling: the same dwelling advertised twice is two offers.
_Avoid_: listing (a page where guests book stays), ad, rental, unit, property

**Asking price**:
A dollar amount an advertisement states: a rent, a sale price or a
deposit. What the poster wants, not what a tenant signed or a buyer paid.
Distinct from a **quote**, Airbnb's price for a stay.
_Avoid_: rent or price alone, sale price, market rent
