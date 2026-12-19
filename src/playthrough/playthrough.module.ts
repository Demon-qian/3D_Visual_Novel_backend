import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { TransactionRunner } from '../database/transaction-runner';
import { LocationModule } from '../location/location.module';
import { SaveModule } from '../save/save.module';
import { StoryModule } from '../story/story.module';
import { PlaythroughChoiceLogEntity } from './entities/playthrough-choice-log.entity';
import { PlaythroughFragmentEntity } from './entities/playthrough-fragment.entity';
import { PlaythroughEntity } from './entities/playthrough.entity';
import { PlaythroughOwnershipGuard } from './playthrough-ownership.guard';
import { PlaythroughController } from './playthrough.controller';
import { PlaythroughRepository } from './playthrough.repository';
import { PlaythroughService } from './playthrough.service';
import { TriggerController } from './trigger.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PlaythroughEntity,
      PlaythroughFragmentEntity,
      PlaythroughChoiceLogEntity,
    ]),
    AuthModule,
    StoryModule,
    LocationModule,
    SaveModule,
  ],
  controllers: [PlaythroughController, TriggerController],
  providers: [
    PlaythroughRepository,
    PlaythroughService,
    PlaythroughOwnershipGuard,
    TransactionRunner,
  ],
  exports: [PlaythroughService, PlaythroughRepository, PlaythroughOwnershipGuard],
})
export class PlaythroughModule {}
