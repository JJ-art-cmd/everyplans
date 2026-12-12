#include "EnemyBrainComponent.h"
#include "CombatComponent.h"
#include "CombatMoveData.h"
#include "CombatSubsystem.h"
#include "AIController.h"
#include "GameFramework/Character.h"
#include "Kismet/GameplayStatics.h"

UEnemyBrainComponent::UEnemyBrainComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
}

void UEnemyBrainComponent::BeginPlay()
{
	Super::BeginPlay();
	Combat = GetOwner()->FindComponentByClass<UCombatComponent>();
	if (Combat.IsValid()) Combat->bIsEnemy = true;
	Cooldown = FMath::FRandRange(1.f, 2.5f);
	StrafeSign = FMath::RandBool() ? 1.f : -1.f;
}

void UEnemyBrainComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	ACharacter* Me = Cast<ACharacter>(GetOwner());
	APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!Me || !Player || !Combat.IsValid()) return;
	AAIController* AI = Cast<AAIController>(Me->GetController());
	if (!AI) return;

	UCombatComponent* PlayerCombat = Player->FindComponentByClass<UCombatComponent>();
	if (PlayerCombat && PlayerCombat->GetState() == ECombatState::Dead) { AI->StopMovement(); return; }
	if (Combat->GetState() != ECombatState::Free) return;

	Cooldown -= DeltaTime;
	RepathTimer -= DeltaTime;
	const FVector To = Player->GetActorLocation() - Me->GetActorLocation();
	const float Dist = To.Size2D();
	UCombatSubsystem* Sub = GetWorld()->GetSubsystem<UCombatSubsystem>();

	// face the player smoothly while not travelling (avoids snapping round)
	if (Dist < HoverRange + 100.f)
	{
		const FRotator R = FMath::RInterpTo(Me->GetActorRotation(), To.Rotation(), DeltaTime, 5.f);
		Me->SetActorRotation(FRotator(0, R.Yaw, 0));
	}

	if (Cooldown <= 0.f && Sub)
	{
		UCombatMoveData* Pick = nullptr;
		if (Dist < AttackRange + 40.f && Attacks.Num() > 0) Pick = Attacks[FMath::RandRange(0, Attacks.Num() - 1)];
		else if (GapCloser && Dist > 500.f && Dist < 900.f) Pick = GapCloser;
		if (Pick && Sub->TakeToken(Combat.Get()))
		{
			AI->StopMovement();
			if (Combat->StartMove(Pick))
			{
				Cooldown = FMath::FRandRange(CooldownRange.X, CooldownRange.Y);
				return;
			}
			Sub->ReleaseToken(Combat.Get());
		}
	}

	if (RepathTimer > 0.f) return;
	RepathTimer = 0.35f;
	if (Dist > HoverRange)
	{
		AI->MoveToActor(Player, AttackRange * 0.8f, true, true, true);
	}
	else
	{
		// circle at mid range until a token frees up
		if (FMath::FRand() < 0.08f) StrafeSign *= -1.f;
		const FVector Side = FVector::CrossProduct(FVector::UpVector, To.GetSafeNormal2D()) * StrafeSign;
		const FVector Goal = Me->GetActorLocation() + Side * 150.f + To.GetSafeNormal2D() * (Dist > AttackRange + 60.f ? 60.f : -20.f);
		AI->MoveToLocation(Goal, 30.f, false, true, true, true);
	}
}
