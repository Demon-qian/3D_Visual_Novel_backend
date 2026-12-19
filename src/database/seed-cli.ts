import { loadEnv } from '../config/load-env';
import { seedDatabase, StorySeedValidationError } from './seed/run-seed';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const useTestDatabase = args.includes('--test');
  const contentArg = args.find((arg) => !arg.startsWith('--'));
  const env = loadEnv();
  const database = useTestDatabase ? env.DB_TEST_DATABASE : env.DB_DATABASE;

  try {
    const summary = await seedDatabase(env, {
      database,
      contentDirectory: contentArg,
    });
    const demoUserLabel =
      summary.demoUser === null
        ? 'skipped'
        : `${summary.demoUser.username}(${summary.demoUser.created ? 'created' : 'existing'})`;
    console.log(
      `Seed passed: database=${summary.database}, content v${summary.content.contentVersion}, locations=${summary.content.locations}, fragments=${summary.content.fragments}, sceneLayouts=${summary.content.sceneLayouts}, storyNodes=${summary.content.storyNodes}, storyChoices=${summary.content.storyChoices}, demoUser=${demoUserLabel}`,
    );
  } catch (error) {
    if (error instanceof StorySeedValidationError) {
      console.error(`Seed 取消：${error.message}`);
      for (const issue of error.issues) {
        console.error(`- [${issue.path}] ${issue.message}`);
      }
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
