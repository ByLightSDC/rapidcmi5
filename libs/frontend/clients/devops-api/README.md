# frontend-clients-devops-api

`src/lib/swagger.json` describes only the operations and the types that this repository uses. To
use another one, add its path and its schemas to that file and its API group to `src/index.ts`.

To generate the client again from that file (Java 11 or later is needed):

```
cd libs/frontend/clients/devops-api/src/lib
./regen_client.sh
```
