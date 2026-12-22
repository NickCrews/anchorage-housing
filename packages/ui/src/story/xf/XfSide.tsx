import type { FC } from 'react';
import { Grid } from '../../workspace/Grid';
import { LayerMap } from '../../workspace/LayerMap';
import { TYPE_COLOR } from '../../workspace/palette';
import { useXf } from './context';
import { XfReady } from './XfProvider';

interface XfSideProps {
  /** The column that colors the map's dots. */
  colorBy: string;
  /** The columns the grid shows, in order. */
  columns: readonly string[];
}

/**
 * A chapter's right-hand panel: the listings its filters keep, on a map
 * above a grid. Clicking a dot or a row opens that listing's record.
 */
export const XfSide: FC<XfSideProps> = (props) => (
  <div className="bg-card flex h-full flex-col overflow-hidden rounded-lg border shadow-sm">
    <XfReady>
      <Panel {...props} />
    </XfReady>
  </div>
);

const Panel: FC<XfSideProps> = ({ colorBy, columns }) => {
  const { view } = useXf();
  return (
    <>
      <div className="relative min-h-0 flex-[5]">
        <LayerMap layers={[{ view, backdrop: true, style: { shape: 'points', colorBy, color: TYPE_COLOR.listing, size: 4, opacity: 0.85 } }]} />
      </div>
      <div className="min-h-0 flex-[4] border-t">
        <Grid view={view} columns={columns} />
      </div>
    </>
  );
};
