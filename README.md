# Welcome to Legacy Made 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Set up environment variables

   Copy `.env.example` to `.env` and fill in the required values:

   ```bash
   cp .env.example .env
   ```

3. Start the app

   ```bash
   npm start
   ```

   Use the npm scripts, not `npx expo start`. The scripts select the development variant; without them, the app reads the production settings.

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Environment Variables

Create a `.env` file in the project root with the following variables:

### Development

`npm start`, `npm run ios` and `npm run android` read these. After a change, restart the command. You don't need a new build.

| Variable | Description |
|----------|-------------|
| `EXPO_PUBLIC_API_URL_DEV` | Address of the API: a [development stack](#run-against-a-development-stack) or a local API. |
| `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY_DEV` | Publishable key of the Clerk **development** instance (`pk_test_...`). It must be the instance that the API uses. |
| `EXPO_PUBLIC_RC_TEST_STORE_API_KEY` | Optional. RevenueCat Test Store key, to try the paywall with simulated purchases. |

### Production

Production builds read `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY` instead.

### Optional (External Links)

These variables configure the external website URLs used throughout the app. All have sensible defaults pointing to `https://mylegacymade.com`.

| Variable | Default | Description |
|----------|---------|-------------|
| `EXPO_PUBLIC_BASE_URL` | `https://mylegacymade.com` | Base URL used to construct other link defaults. Only needed if hosting on a different domain. |
| `EXPO_PUBLIC_HELP_URL` | `{BASE_URL}/help` | URL for the help/FAQ page. |
| `EXPO_PUBLIC_SUPPORT_URL` | `{BASE_URL}/support` | URL for the contact support page. |
| `EXPO_PUBLIC_PRIVACY_POLICY_URL` | `{BASE_URL}/privacy-policy` | URL for the privacy policy page. |
| `EXPO_PUBLIC_TERMS_URL` | `{BASE_URL}/terms-of-service` | URL for the terms of service page. |
| `EXPO_PUBLIC_UPGRADE_URL` | `{BASE_URL}/upgrade` | URL for the subscription upgrade page. |

## Run against a development stack

A stack is a private copy of the API with sample data, so you can use the app without touching production. The `legacy-made-api` repo starts one, and its `stack/README.md` lists what each kind of stack needs.

1. In `legacy-made-api`, start a stack:

   | The app runs on | Start |
   |-----------------|-------|
   | A simulator or emulator on the same computer | `npm run stack -- up` (free) |
   | A phone, or another computer | `npm run stack:hosted -- up <owner>-<purpose>` |

   > **A hosted stack bills by the minute until it is deleted, even if nobody uses it.** Run `down` as soon as you finish.

2. In this repo's `.env`, set `EXPO_PUBLIC_API_URL_DEV` to the address it prints, and `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY_DEV` to the `CLERK_PUBLIC_KEY` in its `stack/.env`. For a hosted stack, `STACK_RAILWAY_TOKEN` is enough to look up the public keys, including the one for the paywall. This prints the lines to add:

   ```bash
   RAILWAY_TOKEN=$STACK_RAILWAY_TOKEN railway environment config --json </dev/null | jq -r '.sharedVariables |
     "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY_DEV=\(.CLERK_PUBLIC_KEY.value)",
     "EXPO_PUBLIC_RC_TEST_STORE_API_KEY=\(.EXPO_PUBLIC_RC_TEST_STORE_API_KEY.value)"'
   ```

   Without the `jq` filter, the command also prints secret keys.

   An Android emulator can't open the computer's `localhost` until you run `adb reverse tcp:<port> tcp:<port>`.
3. Run `npm start` and open the app in a [development build](https://docs.expo.dev/develop/development-builds/introduction/). A phone must be on the computer's network, or use a [tunnel](https://docs.expo.dev/more/expo-cli/#tunneling): `npm start -- --tunnel`.
4. Sign in as `stack-agent+clerk_test@example.com` with the code `424242`.
5. When you finish, delete the stack: `npm run stack -- down`, or `npm run stack:hosted -- down <name>`.

Good to know:

- **The first device to sign in encrypts the sample data with its own key.** A second device, or the same one after its app data is cleared, is asked to recover access. To start over with fresh sample data, run `npm run stack -- reset`, or `npm run stack:hosted -- run <name> reset`.
- **On Android, a development build uses the same package name as the store app**, so a phone can't have both. Uninstalling the store app deletes that phone's encryption keys. Set up Key Backup in the app first, or use another device.

## Releasing

Merging to `main` runs the checks and releases nothing. A release starts when you push a tag, for example by [publishing a release on GitHub](https://github.com/Legacy-Made-LLC/legacy-made/releases/new) with a new tag.

The "Release tags" rule in the repository settings limits who can push `v*` and `update-*` tags. Each run first checks that the version in the tag matches `version` in `app.config.ts`, and stops if it doesn't.

| Release | Tag | What happens |
| --- | --- | --- |
| Store | `v1.5.0` | Builds both apps and sends them to TestFlight and Google Play internal testing. Releasing to the public stays a manual step in each store. |
| Over the air | `update-1.4.2-1` | Updates every phone and tester whose installed app matches this code, with no store review. |

**Which one:** use an over-the-air update for small fixes to screens, wording or logic. Use a store release for native code, a new native package, app config, a new version number, or a feature that Apple or Google should review.

### Store release

1. Merge a change to `version` in `app.config.ts`.
2. Tag that merge commit with `v` and the same version.

### Over-the-air update

1. Leave `version` alone. Changing it means the update matches no installed app.
2. Merge the fix, then tag the merge commit `update-<app version>-<number>`. The number goes up by one for each update to that version. The update ships everything in that commit, not only the fix.
3. Watch the run in Expo. It fails without publishing if no production build matches the code on both platforms.

If `main` has a newer version, native or config changes, or anything that isn't ready to ship, release the fix from a branch:

1. Create a branch such as `release/1.4.x` from the live version's latest `v` or `update-` tag. Version 1.4.2 has no `v` tag, so until its first update, branch from the merge commit that added this section.
2. Open the fix as a pull request into that branch, and tag the merge commit there.
3. Merge the fix into `main` too.

**To take an update back**, run `npx eas-cli update:rollback <group ID>` twice: once with the iOS group ID and once with the Android one, both shown in the Expo run. Deleting the tag doesn't undo anything.

**Don't tag a commit whose message contains `[eas skip]`.** Expo ignores it.

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
