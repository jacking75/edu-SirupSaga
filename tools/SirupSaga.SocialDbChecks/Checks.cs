using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    static void Ensure(bool value,string code){if(!value)throw new PersistenceException("check_"+code);}
    static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("expected_"+code);}
    static async Task Exec(IDbSessionFactory sessions,string sql,object values)
    {
        await using var session=await sessions.OpenAsync(CancellationToken.None);await using var command=session.Connection.CreateCommand();command.CommandText=sql;
        foreach(var p in values.GetType().GetProperties()){var parameter=command.CreateParameter();parameter.ParameterName="@"+p.Name;parameter.Value=p.GetValue(values)??DBNull.Value;command.Parameters.Add(parameter);}
        await command.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,AbilityRules abilities,CombatRules combat)
    {
        var location=new CombatLocation(1,1,100000000,Guid.Empty);var channel2=location with{ChannelId=2};
        async Task<(CharacterView Character,CombatOwner Owner,CombatLocation Location)> Player(string prefix,int channel=1)
        {
            var name=prefix+Guid.NewGuid().ToString("N")[..10];var password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,channel);var consumed=await repo.ConsumeTicketAsync(ticket.Ticket,channel);
            var active=await repo.ActivateAndLoadAsync(consumed.AdmissionId,"social-check");
            var owner=new CombatOwner(character.CharacterId,consumed.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch);
            var loc=location with{ChannelId=channel};
            // 결정적인 fixture 수명만 연장하며 real-time 대기 검증을 만들지 않는다.
            await Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=@until WHERE CharacterId=@id",new{id=Guid.Parse(character.CharacterId).ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
            await Exec(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=@until WHERE CharacterId=@id AND State='active'",new{id=Guid.Parse(character.CharacterId).ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
            await repo.UpdateSocialPresenceAsync(owner,loc,50,50,1,0);
            return(character,owner,loc);
        }
        var a=await Player("sa");var b=await Player("sb");var c=await Player("sc",2);
        Guid A=Guid.Parse(a.Character.CharacterId),B=Guid.Parse(b.Character.CharacterId),C=Guid.Parse(c.Character.CharacterId);
        async Task<SocialCommand> Work(CombatOwner owner,CombatLocation loc,SocialAction action,Guid target=default,Guid invite=default,SocialChannel channel=SocialChannel.Local,string text="")
            =>new(Guid.NewGuid(),action,"",target,invite,channel,text,(await repo.LoadSocialAsync(owner,loc)).Revision);
        async Task<SocialOperationReceipt> Do(CombatOwner owner,CombatLocation loc,SocialAction action,Guid target=default,Guid invite=default,SocialChannel channel=SocialChannel.Local,string text="")
            =>await repo.ExecuteSocialAsync(owner,loc,await Work(owner,loc,action,target,invite,channel,text));
        async Task Flush(CombatOwner owner,CombatLocation loc)
        {foreach(var message in await repo.ReadSocialOutboxAsync(owner,loc))await repo.AcknowledgeSocialAsync(owner,loc,message.EventId);}

        var forged=await Do(b.Owner,location,SocialAction.BuddyAccept,invite:Guid.NewGuid());Ensure(!forged.Accepted && forged.Code=="invitation_invalid","accept_requires_actual_invitation");
        var invite=await Work(a.Owner,location,SocialAction.BuddyInvite,B);
        var duplicate=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.ExecuteSocialAsync(a.Owner,location,invite)));
        Ensure(duplicate.All(r=>r.Accepted && r.Revision==duplicate[0].Revision) && (await repo.LoadSocialAsync(b.Owner,location)).Invitations.Length==1,"one_invitation_under_four_retries");
        await Reject(()=>repo.ExecuteSocialAsync(a.Owner,location,invite with{TargetCharacterId=C}),"social_payload_conflict");
        var duplicateInvite=await Do(a.Owner,location,SocialAction.BuddyInvite,B);Ensure(!duplicateInvite.Accepted && duplicateInvite.Code=="invitation_exists","new_operation_cannot_duplicate_invitation");
        Ensure((await Do(b.Owner,location,SocialAction.BuddyAccept,invite:invite.OperationId)).Accepted,"buddy_accept");
        var restarted=new GameRepository(sessions,items,abilities);
        Ensure((await restarted.LoadSocialAsync(a.Owner,location)).Buddies.Single().CharacterId==B,"restart_full_keeps_relation");
        await repo.UpdateSocialPresenceAsync(b.Owner,location,23,50,1,0);
        var before=(await repo.LoadSocialAsync(a.Owner,location)).Revision;
        await repo.UpdateSocialPresenceAsync(b.Owner,location,21,50,1,0);
        Ensure((await repo.LoadSocialAsync(a.Owner,location)).Revision==before,"hp_does_not_change_membership_revision");
        var refreshed=await repo.RefreshSocialAsync(a.Owner,location,50,50,1,0);
        Ensure(refreshed.Projection.Revision==before&&refreshed.Projection.Buddies.Single().CharacterId==B&&
            refreshed.Projection.Buddies.Single().Hp==21,"combined_refresh_preserves_buddy_current_presence");
        await Reject(()=>repo.RefreshSocialAsync(a.Owner with{OwnerEpoch=a.Owner.OwnerEpoch+1},location,50,50,1,0),"lease_lost");

        Ensure((await Do(a.Owner,location,SocialAction.PartyCreate)).Accepted,"party_create");
        var partyInvite=await Do(a.Owner,location,SocialAction.PartyInvite,B);
        Ensure(partyInvite.Accepted && (await Do(b.Owner,location,SocialAction.PartyAccept,invite:partyInvite.OperationId)).Accepted,"party_join");
        var kick=await Do(b.Owner,location,SocialAction.PartyKick,A);Ensure(!kick.Accepted && kick.Code=="party_leader_required","nonleader_cannot_kick");
        var full=await repo.LoadSocialAsync(a.Owner,location);
        Ensure(full.PartyMembers.Length==2 && full.PartyMembers.Single(p=>p.CharacterId==B).Hp==21 && full.LeaderCharacterId==A,"party_authoritative_roster_hp");
        var plan=WorldSocialRules.SplitExperience(11,A,full.PartyMembers.Select(p=>p.CharacterId).ToArray(),full.PartyMembers);
        Ensure(plan.Count==2 && plan.Values.Sum()==11,"party_exp_rounding_preserves_total");
        var assetsA=await repo.LoadAbilityCharacterAsync(a.Owner,location);var assetsB=await repo.LoadAbilityCharacterAsync(b.Owner,location);
        var reward=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),location,100100,
            [new(a.Owner,plan[A],50,50,assetsA.Assets.BaseState.StatsRevision),new(b.Owner,plan[B],21,50,assetsB.Assets.BaseState.StatsRevision)],[],
            new(full.PartyId,full.Revision,[A,B]));
        var rewardResults=await Task.WhenAll(Enumerable.Range(0,3).Select(_=>repo.CommitKillRewardAsync(reward,combat)));
        Ensure(rewardResults.All(r=>r.KillRewardId==reward.KillRewardId) && (await repo.LoadAbilityCharacterAsync(a.Owner,location)).Assets.BaseState.Exp==plan[A] && (await repo.LoadAbilityCharacterAsync(b.Owner,location)).Assets.BaseState.Exp==plan[B],"party_exp_atomic_and_idempotent");
        var afterA=(await repo.LoadAbilityCharacterAsync(a.Owner,location)).Assets.BaseState;
        var afterB=(await repo.LoadAbilityCharacterAsync(b.Owner,location)).Assets.BaseState;
        var lateFailure=reward with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(a.Owner,1,afterA.Hp,afterA.Mp,afterA.StatsRevision),new(b.Owner,1,afterB.Hp,afterB.Mp,afterB.StatsRevision+999)]};
        await Reject(()=>repo.CommitKillRewardAsync(lateFailure,combat),"stats_revision_conflict");
        Ensure((await repo.LoadAbilityCharacterAsync(a.Owner,location)).Assets.BaseState==afterA && (await repo.LoadAbilityCharacterAsync(b.Owner,location)).Assets.BaseState==afterB,"late_party_recipient_failure_rolls_back_all");
        await Reject(()=>repo.CommitKillRewardAsync(reward with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Party=reward.Party! with{MembershipRevision=full.Revision-1}},combat),"party_reward_membership_conflict");
        await Flush(a.Owner,location);await Flush(b.Owner,location);await Flush(c.Owner,channel2);

        var chat=await Work(a.Owner,location,SocialAction.Chat,channel:SocialChannel.Local,text:"지역 검증");
        Ensure((await repo.ExecuteSocialAsync(a.Owner,location,chat)).Accepted,"local_chat");await repo.ExecuteSocialAsync(a.Owner,location,chat);
        Ensure((await repo.ReadSocialOutboxAsync(b.Owner,location)).Count(m=>m.MessageId==chat.OperationId)==1 && (await repo.ReadSocialOutboxAsync(c.Owner,channel2)).Length==0,"chat_duplicate_and_channel_isolation");
        var unacked=await restarted.ReadSocialOutboxAsync(b.Owner,location);Ensure(unacked.Single().MessageId==chat.OperationId,"restart_replays_lost_event");
        await Reject(()=>repo.AcknowledgeSocialAsync(b.Owner with{OwnerEpoch=b.Owner.OwnerEpoch+1},location,chat.OperationId),"lease_lost");
        Ensure((await repo.ReadSocialOutboxAsync(b.Owner,location)).Length==1,"old_owner_cannot_ack_new_delivery");
        await repo.AcknowledgeSocialAsync(b.Owner,location,chat.OperationId);await repo.AcknowledgeSocialAsync(b.Owner,location,chat.OperationId);
        Ensure((await repo.ReadSocialOutboxAsync(b.Owner,location)).Length==0,"ack_is_idempotent");
        var partyChat=await Do(a.Owner,location,SocialAction.Chat,C,channel:SocialChannel.Party,text:"파티 권한 검증");
        Ensure(partyChat.Accepted && (await repo.ReadSocialOutboxAsync(c.Owner,channel2)).Length==0,"client_target_cannot_forge_party_recipient");
        var worldChat=await Do(a.Owner,location,SocialAction.Chat,channel:SocialChannel.World,text:"월드 검증");
        Ensure(worldChat.Accepted && (await repo.ReadSocialOutboxAsync(c.Owner,channel2)).Single().MessageId==worldChat.OperationId,"world_cross_channel");
        var whisper=await Do(a.Owner,location,SocialAction.Chat,C,channel:SocialChannel.Whisper,text:"귓속말 검증");Ensure(whisper.Accepted,"whisper_target");
        var buddy=await Do(a.Owner,location,SocialAction.Chat,channel:SocialChannel.Buddy,text:"친구 검증");Ensure(buddy.Accepted,"buddy_membership_chat");
        Ensure((await Do(a.Owner,location,SocialAction.PartyKick,B)).Accepted && (await repo.LoadSocialAsync(b.Owner,location)).PartyId==Guid.Empty,"leader_kick_full");
        var noParty=await Do(b.Owner,location,SocialAction.Chat,channel:SocialChannel.Party,text:"위조");Ensure(!noParty.Accepted,"former_member_cannot_party_chat");
        var inviteAgain=await Do(a.Owner,location,SocialAction.PartyInvite,B);Ensure((await Do(b.Owner,location,SocialAction.PartyReject,invite:inviteAgain.OperationId)).Accepted,"party_reject");
        var second=await Do(a.Owner,location,SocialAction.PartyInvite,B);Ensure((await Do(b.Owner,location,SocialAction.PartyAccept,invite:second.OperationId)).Accepted,"party_rejoin");
        Ensure((await Do(b.Owner,location,SocialAction.PartyLeave)).Accepted && (await Do(b.Owner,location,SocialAction.PartyCreate)).Accepted,"member_leave_then_new_party");
        Ensure((await Do(b.Owner,location,SocialAction.PartyLeave)).Accepted,"leader_leave_disbands");
        var buddyInvite=await Do(a.Owner,location,SocialAction.BuddyInvite,C);
        Ensure((await Do(c.Owner,channel2,SocialAction.BuddyReject,invite:buddyInvite.OperationId)).Accepted,"buddy_reject");
        var buddyAgain=await Do(a.Owner,location,SocialAction.BuddyInvite,C);
        Ensure((await Do(c.Owner,channel2,SocialAction.BuddyAccept,invite:buddyAgain.OperationId)).Accepted && (await Do(a.Owner,location,SocialAction.BuddyRemove,C)).Accepted && (await repo.LoadSocialAsync(c.Owner,channel2)).Buddies.Length==0,"buddy_remove_bidirectional");
        var sibling=await repo.CreateCharacterAsync(a.Character.AccountId,"ss"+Guid.NewGuid().ToString("N")[..10],1,new());
        var sameAccount=await Do(a.Owner,location,SocialAction.BuddyInvite,Guid.Parse(sibling.CharacterId));
        Ensure(!sameAccount.Accepted && sameAccount.Code=="buddy_same_account","buddy_same_account_rejected");
        for(int index=0;index<4;index++)
        {
            var member=await Player("sm"+index);var memberInvite=await Do(a.Owner,location,SocialAction.PartyInvite,Guid.Parse(member.Character.CharacterId));
            Ensure((await Do(member.Owner,location,SocialAction.PartyAccept,invite:memberInvite.OperationId)).Accepted,"party_fill");
        }
        var last=await Player("sl");var excess=await Player("sx");
        var lastInvite=await Do(a.Owner,location,SocialAction.PartyInvite,Guid.Parse(last.Character.CharacterId));
        var excessInvite=await Do(a.Owner,location,SocialAction.PartyInvite,Guid.Parse(excess.Character.CharacterId));
        var lastWork=await Work(last.Owner,location,SocialAction.PartyAccept,invite:lastInvite.OperationId);
        var excessWork=await Work(excess.Owner,location,SocialAction.PartyAccept,invite:excessInvite.OperationId);
        var finalSlot=await Task.WhenAll(repo.ExecuteSocialAsync(last.Owner,location,lastWork),repo.ExecuteSocialAsync(excess.Owner,location,excessWork));
        Ensure(finalSlot.Count(r=>r.Accepted)==1 && (await repo.LoadSocialAsync(a.Owner,location)).PartyMembers.Length==6,"concurrent_final_party_slot_cannot_overfill");
        await Reject(()=>repo.UpdateSocialPresenceAsync(a.Owner with{OwnerEpoch=a.Owner.OwnerEpoch+1},location,1,50,1,0),"lease_lost");
        await Exec(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@id",new{id=C.ToString("N")});
        var offline=await Do(a.Owner,location,SocialAction.Chat,C,channel:SocialChannel.Whisper,text:"오프라인");Ensure(!offline.Accepted && offline.Code=="social_target_offline","offline_lease_is_authority");
        var finalState=(await repo.LoadAbilityCharacterAsync(a.Owner,location)).Assets.BaseState;
        await repo.SaveAndReleaseAsync(a.Character.CharacterId,a.Owner.OwnerEpoch,finalState,Guid.NewGuid().ToString("D"));
        await repo.DeleteCharacterAsync(a.Character.AccountId,a.Character.CharacterId);
        var afterDelete=await repo.LoadSocialAsync(b.Owner,location);
        Ensure(afterDelete.Buddies.Length==0 && afterDelete.PartyId==Guid.Empty,"deleted_leader_removes_buddies_and_party");
        Console.WriteLine("Social scenarios PASS: 실제 DB 4중 invitation retry·3중 reward retry·삭제와 재시작·5종 chat·lease online fence");
    }
}
