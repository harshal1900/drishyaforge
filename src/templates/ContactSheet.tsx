// Many frames on one picture, for looking over an episode before rendering it.
import {AbsoluteFill, Img, type CalculateMetadataFunction} from 'remotion';

export type SheetProps = {images: {src: string; label: string}[]; width: number; height: number};
const COLUMNS = 4;
const LABEL = 34;

export const sheetMetadata: CalculateMetadataFunction<SheetProps> = ({props}) => ({
  width: COLUMNS * props.width, height: Math.max(1, Math.ceil(props.images.length / COLUMNS)) * (props.height + LABEL),
});

export const ContactSheet = ({images, width, height}: SheetProps) => (
  <AbsoluteFill style={{flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', background: '#000'}}>
    {images.map((image) => (
      <div key={image.label} style={{width, height: height + LABEL}}>
        <div style={{height: LABEL, color: '#fff', font: '22px sans-serif', padding: '4px 8px'}}>{image.label}</div>
        <Img src={image.src} style={{width, height, outline: '1px solid #444'}} />
      </div>
    ))}
  </AbsoluteFill>
);
