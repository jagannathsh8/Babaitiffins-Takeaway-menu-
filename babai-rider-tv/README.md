# Babai Rider TV (Android)

The rider pickup screen as its own app, **straight from Petpooja**: no Babai Console needed. Install it on
the rider TV (Android TV, TV box or tablet) at an outlet with Petpooja.

* **Finds Petpooja by itself:** on the first start it looks for the Petpooja billing PC on the shop Wi-Fi
  (port 3000). If the PC's address changes (router restart), it looks again after a minute without answers.
  The address can also be typed in the settings.
* **Reads the kitchen list every 2 seconds**, the same way the Petpooja KDS app does. It only reads and never
  changes anything in Petpooja.
* **Shows online and delivery orders** by their last 4 digits, grouped by channel (Swiggy, Zomato, ...):
  * **PREPARING:** grey card with an amber bar.
  * **READY:** the card turns green and is called out with the TV's voice. An order is ready when the KOT is
    marked Food ready in Petpooja or the KDS, or every dish on it is ready.
  * **Released:** the order leaves the screen when it is picked up (Petpooja marks it dispatched) or
    cancelled, or when it leaves Petpooja's kitchen list.
* **Optional BIN on each card** (the order's last digit, for outlets with bins 0-9). It is off by default.
* **Kiosk behaviour:** full screen, keeps the screen on, starts when the TV powers on, and can be made the
  TV's home app.
* **If Petpooja stops answering:** a red bar says so and the last orders stay for 2 minutes. After that the
  screen empties.

**Settings:** press **MENU** on the remote, press **Back 5 times**, or tap the top-left corner 5 times.

## What it shares

* **The screen** is the Babai Console's own rider page (`babai-hub/console/screens/rider.html`, with
  `?look=one`), copied into the app at build time.
* **Finding and reading Petpooja** use Babai Screens' code (`babai-screens/src/.../Petpooja.java`, `Net.java`
  and `Voice.java`), also copied at build time.
* **The rules** (which orders, when ready, when released) are the Console's (`babai-hub/rider.go`), in
  `RiderFeed.java`.

## Without the Console, the app does not have

* Food ready marked from the Console or a scanner. Only Petpooja and KDS ready shows.
* Hidden channels.
* The PC voice for TVs without a voice; those TVs get a chime.
* Updates from the Console: install new versions by hand.

## Build (no Android SDK)

```
tools/get-tools.sh <tools dir>                         # once
RT_KS=<path to babai-rider-tv.p12> ./build.sh <tools dir>   # tests, compile, package, sign
```

The signing key (`babai-rider-tv.p12`) is kept out of git, so store it safely. Every update must be signed
with it, or the TVs refuse the update. Signing needs Java 8-11 (`SIGN_JAVA`, or an installed Java 11). Raise
`VERSION_CODE` in `build.sh` for each release.
