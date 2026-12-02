// #cp/soyese: "Soy ese" de películas y series (la pantalla, común con CVJ: js/soyese-pantalla.js).
import { montar } from '../../soyese-pantalla.js';
import { pestanasSala } from '../piezas.js';

export const render = (el, { params = [] }) => montar(el, { ambito: 'cp', params: params.slice(1), nav: pestanasSala('soyese') });
