# Contributing

Thanks for taking the time to improve this project.

1. **Open an issue first** (templates in `.github/ISSUE_TEMPLATE/`) describing the problem or
   the feature and how you would verify it.
2. Fork and branch from `main`. Set up the project as described in the
   [README](README.md#running-the-project).
3. Write the test first, then the change. Behaviour that touches the database needs an e2e test.
4. Run the full check before pushing:

   ```bash
   docker compose up -d postgres
   npm run test:all   # typecheck + unit + e2e
   npm run build
   ```

5. Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`,
   `chore:`) and open a pull request using the template.

Schema changes go in a new TypeORM migration; never edit a migration that has already been merged,
and run `npm run migration:check` to confirm entities and database agree.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE) and
that you will follow the [Code of Conduct](CODE_OF_CONDUCT.md).
