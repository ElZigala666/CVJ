// #soyese: "Soy ese" de los juegos (la pantalla, común con CP, está en js/soyese-pantalla.js).
import { montar } from '../soyese-pantalla.js';

export const render = (el, { params = [] } = {}) => montar(el, { ambito: 'cvj', params });
