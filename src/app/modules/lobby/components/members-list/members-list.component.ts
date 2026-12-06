import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LobbyMember } from '../../models/lobby.model';

const DEFAULT_VISIBLE_MEMBERS = 8;

@Component({
  selector: 'app-members-list',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './members-list.component.html',
  styleUrls: ['./members-list.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MembersListComponent {
  readonly members = input.required<LobbyMember[]>();
  readonly totalCount = input<number>(0);
  readonly isLoading = input<boolean>(false);

  readonly showAll = signal<boolean>(false);

  readonly visibleMembers = computed<LobbyMember[]>(() => {
    const all = this.members();
    return this.showAll() ? all : all.slice(0, DEFAULT_VISIBLE_MEMBERS);
  });

  readonly hasOverflow = computed<boolean>(() => this.members().length > DEFAULT_VISIBLE_MEMBERS);

  toggleViewAll(): void {
    this.showAll.update((current) => !current);
  }
}
