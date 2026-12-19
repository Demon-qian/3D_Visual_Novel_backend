import { resolve } from 'node:path';
import { validateStoryDirectory } from './story-package';

describe('validateStoryDirectory', () => {
  it('validates the repository content package', async () => {
    const result = await validateStoryDirectory(
      resolve(process.cwd(), 'content/story'),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error('仓库内 content/story 应通过校验');
    }
    expect(result.manifest.contentVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(result.content.locations.length).toBeGreaterThan(0);
    expect(result.content.storyNodes.length).toBeGreaterThan(0);
  });

  it('reports missing files as issues instead of throwing', async () => {
    const result = await validateStoryDirectory(
      resolve(process.cwd(), 'content/does-not-exist'),
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.issues).toHaveLength(6);
    expect(result.issues.map((issue) => issue.path)).toContain('manifest.json');
  });
});
