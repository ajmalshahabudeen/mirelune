# Getting help with Mirelune

Start with the [server setup](README.md#run-the-server), [mobile guide](apps/mirelune/docs.md), or [admin guide](apps/admin/docs.md).

## The dashboard won't open

For the Docker Compose setup, check service status and recent logs from the repository root.

```sh
docker compose -f apps/admin/compose.yaml ps
docker compose -f apps/admin/compose.yaml logs --tail=50 admin api worker
```

For the Kiri setup, add `--status` or `--logs` to the launcher command. The launcher also writes a log to `apps/admin/logs/latest.log`.

With the default ports, check [dashboard health](http://localhost:38466/api/health) and [API health](http://localhost:38468/health) separately. If the dashboard loads but registration fails on a fresh install, check the database setup step and make sure the password in `DATABASE_URL` matches `POSTGRES_PASSWORD`.

## My phone can't find the server

1. Connect the phone and server to the same trusted network.
2. In the phone's browser, try the server's health URL, such as `http://192.168.1.50:38468/health`. Replace the example IP with the computer's LAN address. On a phone, `localhost` points to the phone itself.
3. If the health check works, enter the same address **without** `/health` under **Settings → Private LAN Server URL** and tap **Save**. If it fails, check the API service, the configured port, and whether your Wi-Fi network allows devices to communicate with each other.

## Some songs are missing

- **On the phone**, check audio permissions, **Settings → Device Folders**, and **Song filters**. The default filters hide some short clips and messaging app audio.
- **On the server**, look in **Indexed Music** and check **Settings → Folders**. The base Compose setup uses its own storage volume. Upload files there or follow the [drive setup instructions](README.md#run-the-server) to index an existing collection.
- **For offline copies**, use a native build and check **Settings → Offline save location**. Changing this setting affects future saves. Earlier files stay in their original folders.

## Still stuck?

[Search existing issues](https://github.com/ajmalshahabudeen/mirelune/issues). If you can't find an answer, [open an issue](https://github.com/ajmalshahabudeen/mirelune/issues/new/choose) with your version, platform, setup method, and what you tried. Use a blank issue for a setup question.

Remove credentials, personal file paths, server addresses, and private library details before sharing logs or screenshots. Send [security reports](SECURITY.md) and [conduct concerns](CODE_OF_CONDUCT.md) privately.
