import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { ScreenLoaderService } from '../service/screen-loader.service'

@Component({
  selector: 'app-screen-loader',
  standalone: true,
  templateUrl: './screen-loader.component.html',
  styleUrl: './screen-loader.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.is-visible]': 'isVisible()',
    '[attr.aria-hidden]': '!isVisible()',
    '[attr.aria-busy]': 'isVisible()',
  },
})
export class ScreenLoaderComponent {
  private readonly loader = inject(ScreenLoaderService);

  /** Optional per-usage override; otherwise uses the global service state. */
  readonly visible = input<boolean | undefined>(undefined);
  readonly message = input<string | undefined>(undefined);

  /** True when either the global service or the local input wants the loader shown. */
  readonly isVisible = computed(() => this.visible() ?? this.loader.isVisible());

  /** Message precedence: explicit input > service message > default. */
  readonly currentMessage = computed(
    () => this.message() ?? this.loader.message() ?? 'Loading…',
  );

  /** Prefer honoring reduced-motion users. */
  readonly prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}