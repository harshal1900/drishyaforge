# Before serving other people

`npm run doctor -- --hosted` (installed package: `npx drishyaforge doctor --hosted`) checks what a service that takes other people's requests needs. It fails closed: anything it cannot show to be in place counts as missing, and the exit status is 1. Passing is not a security review and not a test of the service.

| Check | Passes when |
| --- | --- |
| malware scanner | `clamscan` is on `PATH`, or `DRISHYAFORGE_CLAMSCAN` names it |
| scanner signatures | `clamscan --version` shows a database at most 7 days old |
| scanner self-test | the standard EICAR test file is refused and a plain file passes. A host antivirus may also react to the test file |
| sign-in | `DF_MODE=hosted` (REST) or `DF_MCP_MODE=remote` (MCP) is set and its settings are accepted. The issuer and sign-in are not exercised |
| session and link secrets | `DF_CSRF_SECRET` (REST) or `DF_MCP_LINK_SECRET` (MCP) is set |
| quotas | no storage or render limit has been switched off with `0` |
| disk for tenants | at least 10 GB free where tenants' projects are kept |
| paid services | consent is not set, or `DRISHYAFORGE_BILLING_REQUIRED=yes` |

For the hosted REST API the host application supplies sign-in, so name its module: `--host-module <file>` (or `DRISHYAFORGE_HOST_MODULE`), exporting `hosted` or a default object with `authenticate`, `engineFor`, `entitlements` and `secureCookies: true` ([REST API](REST_API.md)). The module is imported, so it runs.

## ClamAV

DrishyaForge does not bundle or install it (it is GPL-2.0 and runs as a separate program). Install it yourself, then fetch signatures and keep them current; the commands below come from the projects' usual packaging and have not been run by this repository:

| System | Install | Signatures |
| --- | --- | --- |
| Debian, Ubuntu | `sudo apt-get install clamav clamav-freshclam` | the `clamav-freshclam` service, or `sudo freshclam` |
| macOS (Homebrew) | `brew install clamav` | copy `freshclam.conf.sample` to `freshclam.conf`, remove its `Example` line, run `freshclam` on a schedule |
| Windows | the installer from clamav.net | the same configuration step, then `freshclam.exe` on a schedule |
| Container | build with `--build-arg WITH_CLAMAV=1` | run `freshclam` as root when the container starts, or mount a current database at `/var/lib/clamav` |

`clamscan` loads its whole database for every file, which takes noticeable time and over 1 GB of memory. Set `DRISHYAFORGE_SCAN=strict` to require it for local imports too; uploads from remote clients are always scanned or refused.
