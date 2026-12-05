import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LobbyMember } from '../../models/lobby.model';

@Component({
  selector: 'app-members-list',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './members-list.component.html',
  styleUrls: ['./members-list.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class MembersListComponent {
  @Input({ required: true }) members: LobbyMember[] = [];
  @Input() totalCount = 0;
}
