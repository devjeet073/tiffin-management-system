import { useState } from 'react';
import { AArrowDown } from 'lucide-react';
import { isSmallText, setSmallText } from '../textSize';
import { MenuItem } from './Menu';

/** The choice belongs to this phone, because it depends on the eyes that read it */
export function TextSizeItem() {
  const [isSmall, setIsSmall] = useState(isSmallText);
  return (
    <MenuItem
      icon={AArrowDown}
      text={(x) => x.simple.smallText}
      isOn={isSmall}
      onClick={() => {
        setSmallText(!isSmall);
        setIsSmall(!isSmall);
      }}
    />
  );
}
