import 'react-native-gesture-handler';
import { registerRootComponent } from 'expo';

import { mountFrame, shouldShowFrame } from './webFrame';

// Version web sur grand écran : cadre d'iPhone 14 Pro (voir webFrame.js).
// Sur un écran étroit, l'app prend toute la fenêtre.
if (shouldShowFrame()) {
  mountFrame();
} else {
  registerRootComponent(require('./App').default);
}
