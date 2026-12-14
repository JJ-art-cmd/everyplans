#include "AnimNotifyState_CombatWindow.h"
#include "Components/SkeletalMeshComponent.h"
#include "GameFramework/Actor.h"

static UCombatComponent* FindCombat(USkeletalMeshComponent* Mesh)
{
	AActor* Owner = Mesh ? Mesh->GetOwner() : nullptr;
	return Owner ? Owner->FindComponentByClass<UCombatComponent>() : nullptr;
}

void UAnimNotifyState_CombatWindow::NotifyBegin(USkeletalMeshComponent* MeshComp, UAnimSequenceBase* Animation, float TotalDuration, const FAnimNotifyEventReference& EventReference)
{
	Super::NotifyBegin(MeshComp, Animation, TotalDuration, EventReference);
	if (UCombatComponent* C = FindCombat(MeshComp)) C->BeginWindow(Window, TotalDuration);
}

void UAnimNotifyState_CombatWindow::NotifyEnd(USkeletalMeshComponent* MeshComp, UAnimSequenceBase* Animation, const FAnimNotifyEventReference& EventReference)
{
	Super::NotifyEnd(MeshComp, Animation, EventReference);
	if (UCombatComponent* C = FindCombat(MeshComp)) C->EndWindow(Window);
}

FString UAnimNotifyState_CombatWindow::GetNotifyName_Implementation() const
{
	switch (Window)
	{
	case ECombatWindow::Hit: return TEXT("Hit");
	case ECombatWindow::Combo: return TEXT("Combo");
	case ECombatWindow::Lunge: return TEXT("Lunge");
	case ECombatWindow::Invulnerable: return TEXT("Invulnerable");
	}
	return TEXT("Combat Window");
}
