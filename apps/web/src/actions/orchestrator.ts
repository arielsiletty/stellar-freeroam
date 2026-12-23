import { config } from '@core/config';
import type { EventBus } from '@core/events';
import { createFundRequest, createPaymentRequest, createSwapRequest } from './specs';
import type { ActionRequestLike, ActionServicePort, ActionUiPort } from './types';

export interface ActionOrchestratorOptions {
  readonly service: ActionServicePort;
  readonly ui: ActionUiPort;
  readonly bus: EventBus;
  /** Open the workshop screen, optionally focused on a deployed contract. */
  readonly openWorkshop?: (contractId: string | null) => void;
}

/**
 * Routes world interactions to the single action flow. Read-only stations open
 * their learning card or screen directly; blockchain stations open the action
 * panel through the UI controller. All side effects go through the service.
 */
export class ActionOrchestrator {
  private readonly service: ActionServicePort;
  private readonly ui: ActionUiPort;
  private readonly openWorkshop: ((contractId: string | null) => void) | undefined;
  private readonly unsubscribe: () => void;
  private token = 0;
  private disposed = false;

  constructor(options: ActionOrchestratorOptions) {
    this.service = options.service;
    this.ui = options.ui;
    this.openWorkshop = options.openWorkshop;
    this.unsubscribe = options.bus.on('interact', (event) => {
      void this.handleInteract(event.id);
    });
  }

  async handleInteract(id: string): Promise<void> {
    if (this.disposed) return;
    if (this.ui.screen.value !== 'game' || this.ui.action.value !== null) return;

    switch (id) {
      case 'wallet-sign':
        this.ui.showLearningMoment('lm.keypair');
        return;
      case 'fee-booth':
        this.ui.showLearningMoment('lm.fee', { feeStroops: config.network.baseFeeStroops });
        return;
      case 'ledger-tower':
        this.ui.navigate('history');
        return;
      case 'observatory':
        this.ui.showLearningMoment('lm.explorer');
        return;
      case 'workshop':
        if (this.openWorkshop) this.openWorkshop(null);
        else this.ui.navigate('workshop');
        return;
      case 'friendbot-fountain': {
        this.token += 1;
        this.ui.openAction(createFundRequest(this.service));
        return;
      }
      case 'post-office': {
        const token = (this.token += 1);
        let request: ActionRequestLike;
        try {
          request = await createPaymentRequest(this.service);
        } catch {
          request = this.failedPaymentRequest();
        }
        if (this.disposed || token !== this.token) return;
        if (this.ui.screen.value !== 'game' || this.ui.action.value !== null) return;
        this.ui.openAction(request);
        return;
      }
      case 'soroswap-gate': {
        const token = (this.token += 1);
        let request: ActionRequestLike;
        try {
          request = await createSwapRequest(this.service);
        } catch {
          request = this.failedSwapRequest();
        }
        if (this.disposed || token !== this.token) return;
        if (this.ui.screen.value !== 'game' || this.ui.action.value !== null) return;
        this.ui.openAction(request);
        return;
      }
      default: {
        // Markers are handled by the mission engine; contract buildings open
        // the workshop on that contract.
        if (id.startsWith('contract-')) {
          const contractId = id.slice('contract-'.length);
          if (contractId.length > 0) {
            if (this.openWorkshop) this.openWorkshop(contractId);
            else this.ui.navigate('workshop');
          }
        }
        return;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.token += 1;
    this.unsubscribe();
  }

  private failedSwapRequest(): ActionRequestLike {
    return {
      kind: 'swap',
      titleKey: 'action.swap.title',
      effectKey: 'action.swap.effect',
      costKey: 'action.swap.cost',
      changeKey: 'action.swap.change',
      previewErrorKey: 'errors.swap.failed',
      run: () => this.service.swap(config.soroswap.defaultAmountXlm),
    };
  }

  private failedPaymentRequest(): ActionRequestLike {
    return {
      kind: 'payment',
      titleKey: 'action.payment.title',
      effectKey: 'action.payment.effect',
      costKey: 'action.payment.cost',
      changeKey: 'action.payment.change',
      previewErrorKey: 'errors.tx.failed',
      run: () => this.service.sendPayment(
        config.missions.paymentRecipient,
        config.missions.paymentAmountXlm,
      ),
    };
  }
}
