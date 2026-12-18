import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useZoomToObject } from '../../../hooks/useZoomToObject';
import { getContourId } from '../../../utils/objectUtils';
import { calculateRenderedImageDimensions } from '../../../utils/canvasUtils';
import {
  useClearSelection,
  useImageObject,
  useObjectsList,
  useSelectObject,
} from '../../../stores/selectors/annotationSelectors';

/** How long to wait for the object to turn up before giving up on it. */
const GIVE_UP_MS = 15000;

/**
 * `?object=<contour id>` opens the workspace with that object selected and framed --
 * the data manager's object grid links here. Like `?mode=`, an instruction rather than
 * state: applied once the object has loaded, then stripped from the URL.
 */
const useFocusObjectFromUrl = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('object');
  const objectsList = useObjectsList();
  const imageObject = useImageObject();
  const selectObject = useSelectObject();
  const clearSelection = useClearSelection();
  const { zoomToObject } = useZoomToObject({ marginPct: 0.3, maxZoom: 6, minZoom: 1 });
  const startedRef = useRef(null);

  // Strip the instruction, whether it was carried out or not.
  const done = useRef(() => {});
  done.current = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('object');
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    if (!requested) return undefined;
    if (startedRef.current?.id !== requested) startedRef.current = { id: requested, at: Date.now() };
    const timer = setTimeout(() => done.current(), Math.max(0, GIVE_UP_MS - (Date.now() - startedRef.current.at)));

    const target = (objectsList || []).find((obj) => String(getContourId(obj)) === requested);
    if (!target || !imageObject?.width) return () => clearTimeout(timer);

    clearSelection();
    selectObject(target.id);
    // The canvas may still be laying out on the pass that finds the object.
    const frame = setTimeout(() => {
      const container = document.querySelector('[data-canvas-stage]');
      if (container?.offsetWidth && container?.offsetHeight && target.x?.length) {
        const rendered = calculateRenderedImageDimensions(imageObject, container.offsetWidth, container.offsetHeight);
        zoomToObject(
          target,
          { width: imageObject.width, height: imageObject.height },
          { width: container.offsetWidth, height: container.offsetHeight },
          rendered,
          { animateMs: 300 },
        );
      }
      done.current();
    }, 150);
    return () => {
      clearTimeout(timer);
      clearTimeout(frame);
    };
  }, [requested, objectsList, imageObject, selectObject, clearSelection, zoomToObject]);
};

export default useFocusObjectFromUrl;
