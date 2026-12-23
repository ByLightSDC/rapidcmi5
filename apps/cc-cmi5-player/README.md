## CMI5 player

<a id="toc" name="toc">**Quick Links**</a> <br/>
[About](#about-app) <br/>
[Serve App](#serve-app) <br/>
[Test in Player](#test-in-player) <br/>
[Local Testing](#local-tests) <br/>

### <a name="about-app">About</a>

React app renders markup into a slide presentation.

---

### <a name="serve-app">Serve App</a>

To serve

```bash
   nx serve cc-cmi5-player --skip-nx-cache
```

If running locally, you will need to authenticate and reroute to a course

---

### <a name="env-vars">Env Vars</a>

Environment Variables

```bash
   # Run content in legacy slide renderer
   NX_PUBLIC_CMI5_PLAYER_VERSION=0
```

Certain env vars can be overridden by editing cfg.json

---

### <a name="test-in-player">Test in Player</a>

"Test in player" in the editor sends the open lesson to the player's development server, which keeps it in `src/test` (ignored by git) and serves it to the player. Nothing of this is part of a released player.

```bash
   npx nx serve cc-cmi5-player --port=4201
```

- The server limits which browser pages can send a lesson: pages on `http://localhost`, `http://127.0.0.1` and `http://[::1]`, on any port. These defaults are http only. A request without an `Origin` header, as `curl` and `npm run launch:au` send it, is accepted.
- When the editor has another address or uses https, name its origin before you start the player: the scheme, the host and the port, without a path. Separate several origins with a comma.

  ```bash
     PLAYER_EDITOR_ORIGINS=http://editor.example.com:4200 npx nx serve cc-cmi5-player --port=4201
  ```

- An upload can have up to 1 GiB. It is loaded only when every file fits inside the test folder. When it cannot be loaded, the previous lesson stays. If its files cannot be put back in place, the message names the folder that holds them.
- `src/test/au` has to be a real folder. A link inside `src/test` is served only when it leads to a file in there. A file whose own name starts with a dot is not served, and a file in a folder with such a name is.

---

### <a name="local-tests">Local Testing</a>

In order to test locally, you need a cmi5 course to be present in your published build directory.<br/>
As a one time set up, copy the placeholder files into the nx project. Note - this directory is ignored by git.

##### Destination Path

/apps/cc-cmi5-player/src/test/

Then, edit the project config to automatically copy these files into the output folder during build

##### Project Config

/apps/cc-cmi5-player/project.json

```js
{
  "assets": [
          "apps/cc-cmi5-player/src/assets",
         {
            "input": "apps/cc-cmi5-player/src/test/",
            "glob": "**/*",
            "output": "."
          }
        ],
}
```

##### Authenticate

replace name and reg
name will appear on Manage Ranges dashboard in Range OS
reg can be used to re-access a scenario previously deployed

    curl -X POST -H "Authorization: Bearer <Your Token>" -H "Content-Type: application/json" -d '{
    "actor": {
    "objectType": "Agent",
    "account": {
      "homePage": "https://moodle.com",
      "name": "test"
    }
    },"reg": "169bb80d-b76b-46ce-b7dc-831438153076",
    "returnUrl": "https://lms.example.com/return"}' https://cpt-player.prod-cp.rangeos.engineering/api/v1/course/21/launch-url/3  | jq -r '.url' | awk -F '?' '{print "http://localhost:4200?" $2}'

    change URL for develop
    https://cpt-player.develop-cp.rangeos.engineering/api/v1/course/513/launch-url/0
