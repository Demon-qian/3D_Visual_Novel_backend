import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FragmentEntity } from './entities/fragment.entity';
import { StoryChoiceEntity } from './entities/story-choice.entity';
import { StoryNodeEntity } from './entities/story-node.entity';
import { StoryRepository } from './story.repository';
import { StoryService } from './story.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      StoryNodeEntity,
      StoryChoiceEntity,
      FragmentEntity,
    ]),
  ],
  providers: [StoryRepository, StoryService],
  exports: [StoryService],
})
export class StoryModule {}
