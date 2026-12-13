import { Injectable } from '@angular/core';

/** Carrega uma página do zero, para o funil renascer com a API certa. Separado para os testes. */
@Injectable({ providedIn: 'root' })
export class PageLocation {
  assign(url: string): void {
    window.location.assign(url);
  }
}
