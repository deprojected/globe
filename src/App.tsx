import { useEffect } from "react";

import './App.css';
import UserInterfaceComponent from './components/UserInterfaceComponent';

/**
 *
 * https://www.geoapify.com/routing-api/#demo
 *
 * TODO :: have a central util to convert coordinates
 * in WindComponent
 * in GlobeComponent
 * in GeoJsonLayerComponent
 *
 * TODO :: remove double borders in countries
 * TODO :: merge geojson with graticule to be a single geometry (performance in terms of draw calls)
 * TODO :: clearer load image function (have a description what the image contains, then read and store data accordingly)
 *
 * @returns
 */
function App() {

  useEffect(() => {

    console.debug('✨ building app component');

  }, []);

  return (
    <>
      {/* <img 
        src="/images/bg_space.jpg"
        id="bgImage"
        style={{
          display: 'none'
        }}
       /> */}
      <div
        style={{
          height: '100%',
          width: '100%',
          overflow: 'hidden',
          // backgroundImage: 'url("/images/bg_space.jpg")',
          // backgroundRepeat: 'no-repeat',
          // backgroundSize: '100%'
        }}
      >
        <UserInterfaceComponent />
      </div>
    </>
  );

};

export default App;
