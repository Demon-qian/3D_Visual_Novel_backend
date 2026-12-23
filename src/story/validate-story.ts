import { resolve } from 'node:path';
import { validateStoryDirectory } from './content/story-package';

async function main(): Promise<void> {
  const directoryInput = process.argv[2] ?? 'content/story';
  const directory = resolve(process.cwd(), directoryInput);
  const result = await validateStoryDirectory(directory);

  if (!result.ok) {
    console.error(`剧情校验失败（${result.issues.length} 项）：${directory}`);
    for (const issue of result.issues) {
      console.error(`- [${issue.path}] ${issue.message}`);
    }
    process.exitCode = 1;
    return;
  }

  const { manifest, content } = result;
  const triggerZoneCount = content.sceneLayouts.reduce(
    (count, layout) => count + layout.layout.triggerZones.length,
    0,
  );
  const portalCount = content.sceneLayouts.reduce(
    (count, layout) => count + (layout.layout.portals?.length ?? 0),
    0,
  );
  console.log(
    `Story validation passed: content v${manifest.contentVersion} (schema v${manifest.schemaVersion}), locations=${content.locations.length}, layouts=${content.sceneLayouts.length}, portals=${portalCount}, triggerZones=${triggerZoneCount}, fragments=${content.fragments.length}, nodes=${content.storyNodes.length}, choices=${content.storyChoices.length}`,
  );
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
