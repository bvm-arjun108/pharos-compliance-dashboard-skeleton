import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <header class="app-header">
      <div class="header-primary">
        <a class="brand" routerLink="/batches" aria-label="Western Union Compliance Operations home">
          <img
            src="assets/images/Western_Image_Logo.png"
            alt="Western Union"
            width="605"
            height="330"
          />
        </a>
        <div class="product-title">
          <strong>Compliance Operations</strong>
        </div>
        <div class="environment-badge" aria-label="Current environment: Local">
          <span></span>
          Local
        </div>
      </div>

      <div class="system-header">
        <div class="system-header__inner">
          <div class="system-header__icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false">
              <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 15l2 2 4-4" />
            </svg>
          </div>
          <div class="system-header__text">
            <strong>Pharos</strong>
            <span>Reporting &amp; reconciliation</span>
          </div>
        </div>
      </div>
    </header>

    <div class="pharos-layout">
      <nav class="view-nav" aria-label="Pharos views">
        <div class="view-nav__inner">
          <a routerLink="/batches" routerLinkActive="active" ariaCurrentWhenActive="page">
            <svg class="view-nav__icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
            Batch View
          </a>
          <a routerLink="/transaction-view" routerLinkActive="active" ariaCurrentWhenActive="page">
            <svg class="view-nav__icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 20h18M6 16v-4m6 4V8m6 8V4" />
            </svg>
            Transaction View
          </a>
          <a routerLink="/report-config" routerLinkActive="active" ariaCurrentWhenActive="page">
            <svg class="view-nav__icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zm0 0v6h6M8 13h8m-8 4h8" />
            </svg>
            Report Config
          </a>
        </div>
      </nav>
      <main><router-outlet /></main>
    </div>
  `
})
export class AppComponent {}
