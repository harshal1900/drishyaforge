import {Composition} from 'remotion';
import {Episode, episodeMetadata, type EpisodeProps} from './Episode';
import {Thumbnail, type ThumbnailProps} from './templates/Thumbnail';
import {ContactSheet, sheetMetadata} from './templates/ContactSheet';
import {output} from './studio/theme';
import {emptyTimeline, Timeline, timelineMetadata} from './timeline/Timeline';

const empty: EpisodeProps = {episode: 'none', take: 'none', scenes: [{id: 'blank', template: 'closing', seconds: 2, props: {headline: 'Pass a spec with --props', takeaway: ''}}]};

const noThumbnail: ThumbnailProps = {design: 'big-name', title: '', name: 'Pass --props', subtitle: '', wall: '', snippet: '', note: '', shot: {file: '', width: 1, height: 1, from: 0, to: 1}};

export const Root = () => (
  <>
    <Composition id="ContactSheet" component={ContactSheet} defaultProps={{images: [], width: 1, height: 1}} calculateMetadata={sheetMetadata} durationInFrames={1} fps={output.fps} width={1080} height={1080} />
    {Object.entries(output.formats).map(([name, size]) => (
      <Composition key={name} id={`Episode-${name}`} component={Episode} defaultProps={empty} calculateMetadata={episodeMetadata} durationInFrames={60} fps={output.fps} {...size} />
    ))}
    {Object.entries(output.formats).map(([name, size]) => (
      <Composition key={`thumb-${name}`} id={`Thumbnail-${name}`} component={Thumbnail} defaultProps={noThumbnail} durationInFrames={1} fps={output.fps} {...size} />
    ))}
    {Object.entries(output.formats).map(([name, size]) => (
      <Composition key={`timeline-${name}`} id={`Timeline-${name}`} component={Timeline} defaultProps={{...emptyTimeline, format: name as keyof typeof output.formats}} calculateMetadata={timelineMetadata} durationInFrames={1} fps={output.fps} {...size} />
    ))}
  </>
);
