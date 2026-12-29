/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Circular dependencies make architecture boundaries meaningless.",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-src-to-server",
      severity: "error",
      comment: "Browser code must never import the Bun server.",
      from: { path: "^src/" },
      to: { path: "^server/" },
    },
    {
      name: "no-server-to-src",
      severity: "error",
      comment: "The Bun server must never import browser code.",
      from: { path: "^server/" },
      to: { path: "^src/" },
    },
    {
      name: "shared-leaf",
      severity: "error",
      comment: "Shared types must not depend on browser or server code.",
      from: { path: "^shared/" },
      to: { path: "^(src|server)/" },
    },
    {
      name: "ui-is-leaf",
      severity: "error",
      comment: "UI kit components must not know about domain modules.",
      from: { path: "^src/lib/ui/" },
      to: { path: "^src/lib/", pathNot: "^src/lib/ui/" },
    },
    {
      name: "ui-kit-npm-deps",
      severity: "error",
      comment:
        "UI kit components may only use svelte, bits-ui, tailwind-variants and phosphor-svelte from npm.",
      from: { path: "^src/lib/ui/" },
      to: {
        // Svelte's compiled imports are unresolved ('unknown'), so restrict bare
        // specifiers here as well as resolved npm packages.
        dependencyTypes: ["npm", "npm-dev", "npm-peer", "npm-optional", "npm-no-pkg", "unknown"],
        pathNot:
          "^(node_modules/)?(svelte|bits-ui|tailwind-variants|phosphor-svelte)(/|$)|^(src/|server/|\\.|/)",
      },
    },
    {
      name: "domain-no-ui",
      severity: "error",
      comment: "Domain controllers must not import UI or app wiring.",
      from: { path: "^src/lib/(archive|model|review|sorter|sync)/" },
      to: { path: "^src/lib/(ui|components|app)/" },
    },
    {
      name: "app-controller-no-ui",
      severity: "error",
      comment: "The app controller orchestrates features; it renders nothing.",
      from: { path: "^src/lib/app/" },
      to: { path: "^src/lib/(ui|components)/" },
    },
    {
      name: "archive-scope",
      severity: "error",
      comment:
        "Archive helpers may only use archive code, shared score types and the pure duplicate detector.",
      from: { path: "^src/lib/archive/" },
      to: {
        path: "^src/lib/",
        pathNot: "^src/lib/(archive|model/protocol)(/|$)|^src/lib/library/duplicates[.]ts$",
      },
    },
    {
      name: "model-scope",
      severity: "error",
      comment: "Model modules stay inside the model feature.",
      from: { path: "^src/lib/model/" },
      to: { path: "^src/lib/", pathNot: "^src/lib/model/" },
    },
    {
      name: "sorter-scope",
      severity: "error",
      comment: "Sorter may use archive/model types and sync run types only.",
      from: { path: "^src/lib/sorter/" },
      to: {
        path: "^src/lib/",
        pathNot: "^src/lib/(sorter|archive|model/protocol|sync/types)(/|$)",
      },
    },
    {
      name: "review-scope",
      severity: "error",
      comment: "Review modules stay in their slice; rebuild may use archive helpers.",
      from: { path: "^src/lib/review/" },
      to: {
        path: "^src/lib/",
        pathNot: "^src/lib/review/|^src/lib/archive/(naming|sort)[.]ts$|^src/lib/db[.]ts$",
      },
    },
    {
      name: "sync-scope",
      severity: "error",
      comment: "Sync modules stay inside the sync feature.",
      from: { path: "^src/lib/sync/" },
      to: { path: "^src/lib/", pathNot: "^src/lib/sync/|^src/lib/db[.]ts$" },
    },
    {
      name: "components-scope",
      severity: "error",
      comment: "Feature UI shells may use the UI kit and controller types only.",
      from: { path: "^src/lib/components/" },
      to: {
        path: "^src/lib/",
        pathNot:
          "^src/lib/(ui|components/(RunCounts|AuthForm|AccountPanel|ReviewRow|CategoriesField)[.]svelte|categories/(store|profiles|presets)[.]ts|sorter/controller|sync/controller|sync/types|review/(types|cluster))(/|$)|^src/lib/app/(context|copy|drop)[.]ts$",
      },
    },
    {
      name: "pages-scope",
      severity: "error",
      comment: "Pages may use app APIs, components, the UI kit and pure library view helpers only.",
      from: { path: "^src/lib/pages/" },
      to: {
        path: "^src/lib/",
        pathNot:
          "^src/lib/(pages/|app/(context|copy|controller)[.]ts$|components/|ui/|review/|library/(grouping|duplicate-search|events|event-view)[.]ts$|faces/(filter|store|cluster-client|people[.]svelte)[.]ts$|sorter/eta[.]ts$)",
      },
    },
    {
      name: "routes-scope",
      severity: "error",
      comment: "SvelteKit routes are composition roots: entry points, pages and $app APIs only.",
      from: { path: "^src/routes/" },
      to: {
        path: "^src/lib/",
        // $app/* imports are virtual modules, so they never match ^src/lib/.
        pathNot:
          "^src/lib/(pages|components|ui|app/(context|controller|copy|types)|archive/sort|categories/store|model/engine|review/(controller|store)|sync/(client|controller|store))[.]ts$|^src/lib/(pages|components|ui)/",
      },
    },
    {
      name: "no-client-barrels",
      severity: "error",
      comment: "Client code avoids barrel files; import component files directly.",
      from: { path: "^src/" },
      to: { path: "^src/lib/.+/index[.](ts|js)$" },
    },
    {
      name: "server-routes-scope",
      severity: "error",
      comment: "Server feature modules must not import bootstrap or CLI scripts.",
      from: { path: "^server/(auth|runs|settings)[.]ts$" },
      to: { path: "^server/(index|main|keygen|rewrap)[.]ts$" },
    },
    {
      name: "server-cli-scope",
      severity: "error",
      comment: "CLI scripts may only use server infrastructure.",
      from: { path: "^server/(keygen|rewrap)[.]ts$" },
      to: { path: "^server/", pathNot: "^server/(config|db|crypto|keys)[.]ts$" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: [
        "\\.test\\.",
        "component-test[.]ts$",
        "tests/e2e/",
        "[.]stryker-tmp/",
        "dist/",
        "coverage/",
      ],
    },
    tsConfig: { fileName: "tsconfig.json" },
  },
};
