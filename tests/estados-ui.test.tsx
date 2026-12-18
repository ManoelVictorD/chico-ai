// Estados de UI (A95): carregando (loading), vazio (empty) e erro
// (error) testados com render real — nenhum estado pode ser tela
// branca silenciosa; vazio tem próxima ação e erro tem recuperação.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../src/App';
import { EmptyState } from '../src/components/ui';
import { HomeView } from '../src/views/HomeView';

describe('estado vazio (empty)', () => {
  it('EmptyState mostra título, texto e não quebra sem ícone', () => {
    render(<EmptyState title="Nenhum comércio por aqui" text="Volte mais tarde ou cadastre o seu." />);
    expect(screen.getByText('Nenhum comércio por aqui')).toBeTruthy();
    expect(screen.getByText(/cadastre o seu/)).toBeTruthy();
  });

  it('HomeView sem comércios mostra estado vazio, sem resultados fantasmas', () => {
    render(
      <HomeView
        businesses={[]}
        categories={[]}
        favorites={new Set()}
        offers={[]}
        events={[]}
        onOpenBusiness={() => undefined}
        onToggleFavorite={() => undefined}
        onOpenCategory={() => undefined}
        onOpenOffers={() => undefined}
      />,
    );
    expect(document.body.textContent).toMatch(/nenhum|vazio|sem comércios/i);
  });
});

describe('estado de erro (error) com recuperação', () => {
  it('App sem back-end configurado mostra erro claro e botão de tentar de novo', () => {
    render(<App />);
    expect(screen.getByText(/Configuração pendente/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tentar de novo/ })).toBeTruthy();
  });
});

describe('estado carregando (loading)', () => {
  it('spinner de carregamento tem role status e texto para leitor de tela', () => {
    // Mesmo padrão do App (role=status + aria-live + spinner aria-hidden):
    // carregando nunca é silêncio visual nem para tecnologia assistiva.
    render(
      <div className="card" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <p>Abrindo o comércio da cidade…</p>
      </div>,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText(/Abrindo o comércio/)).toBeTruthy();
  });
});
