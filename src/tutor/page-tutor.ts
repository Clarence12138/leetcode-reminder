import type { LeetCodeCnClient } from '../leetcode/api-client';
import { askThroughBackground } from './ask-client';
import { DEFAULT_TUTOR_CONFIG, readTutorConfig, subscribeTutorConfig } from './config';
import { TutorContextLoader } from './context-loader';
import { TutorController } from './controller';

/** 组装题目页用的答疑控制器；设置变化即时生效。 */
export function createPageTutor(client: LeetCodeCnClient): TutorController {
  let config = DEFAULT_TUTOR_CONFIG;
  subscribeTutorConfig((next) => { config = next; });
  readTutorConfig().then((stored) => { config = stored; }, () => undefined);
  const loader = new TutorContextLoader(client);
  return new TutorController({
    ask: askThroughBackground,
    getConfig: () => config,
    loadContext: (slug, submissionId, signal) => loader.load(slug, submissionId, signal),
  });
}
