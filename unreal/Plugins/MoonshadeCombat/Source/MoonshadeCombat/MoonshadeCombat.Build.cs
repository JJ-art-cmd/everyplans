using UnrealBuildTool;

public class MoonshadeCombat : ModuleRules
{
	public MoonshadeCombat(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "Niagara", "AIModule" });
	}
}
