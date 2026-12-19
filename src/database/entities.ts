import { UserEntity } from '../auth/entities/user.entity';
import { LocationEntity } from '../location/entities/location.entity';
import { SceneLayoutEntity } from '../location/entities/scene-layout.entity';
import { FragmentEntity } from '../story/entities/fragment.entity';
import { StoryChoiceEntity } from '../story/entities/story-choice.entity';
import { StoryNodeEntity } from '../story/entities/story-node.entity';
import { PlaythroughChoiceLogEntity } from '../playthrough/entities/playthrough-choice-log.entity';
import { PlaythroughFragmentEntity } from '../playthrough/entities/playthrough-fragment.entity';
import { PlaythroughEntity } from '../playthrough/entities/playthrough.entity';
import { SaveSnapshotEntity } from '../save/entities/save-snapshot.entity';

export const ENTITIES = [
  UserEntity,
  LocationEntity,
  FragmentEntity,
  StoryNodeEntity,
  StoryChoiceEntity,
  SceneLayoutEntity,
  PlaythroughEntity,
  PlaythroughFragmentEntity,
  PlaythroughChoiceLogEntity,
  SaveSnapshotEntity,
];
