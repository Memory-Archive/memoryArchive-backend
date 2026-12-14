# Demo data seed

Fills every table with realistic, connected demo data (Egyptian places, memories with
photos and voice notes, tags, friends, collections, comments, reactions, saved places,
reminders, notifications, activity logs and more) so the app has something to show.

It uses the `DB_*` values in your `.env` and nothing else.

```bash
npm run seed -- --dry-run     # try it: runs everything, then rolls back
npm run seed                  # fill the database
npm run seed -- --reset       # remove the previous seed data and fill again
npm run seed -- --reset-only  # remove the seed data only
```

Other options:

- `--share-existing`: also switch about 70% of existing private memories to `friends`, so
  friends can see, comment on and react to them.
- `--existing-new=8`: how many new memories each existing account gets (default 8).
- `DB_SSL=false` in `.env`: for a local MySQL without TLS. TiDB Cloud needs TLS, so leave it out there.

## What happens to existing data

Nothing is deleted or overwritten. Only empty (`NULL`) values are filled in:

- users: display name, bio, profile photo, `email_verified_at`
- memories: description, time, timezone, place, Spotify track; photos (and sometimes a
  voice note) for memories with no media; tags for memories with no tags; about 20% are
  starred when the account has no favourites yet

Every existing account also gets friends among the demo users, a pending friend request,
new memories (including "on this day" ones), collections, saved places, reminders and
notifications.

## Demo accounts

`nour.elsayed`, `omar.khaled`, `salma.fathy`, `youssef.mansour`, `mariam.adel`,
`karim.hassan`, `hana.mostafa` (active), `ziad.farouk` (email not verified, no photo) and
`laila.ibrahim` (disabled). Emails are `<username>@example.com`; the password for all of
them is `Dawenha123!`.

## How reset works

Every row the seed creates has an id starting with `5eed`, so `--reset` can find and remove
exactly those rows. Values filled in on existing rows stay, and so do the seed places
(existing memories may point at them).

Images come from picsum.photos and i.pravatar.cc, audio from soundhelix.com. Their storage
keys start with `seed/`, so deleting one through the API just asks Cloudinary to delete an
image that does not exist, which the backend treats as already deleted.
