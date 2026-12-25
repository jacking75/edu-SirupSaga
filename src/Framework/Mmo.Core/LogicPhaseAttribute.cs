namespace Mmo.Core;

public enum LogicPhase : byte { Zero, A, B, C, D }

[AttributeUsage(AttributeTargets.Method | AttributeTargets.Constructor,
                AllowMultiple = false, Inherited = false)]
public sealed class LogicPhaseAttribute(LogicPhase phase) : Attribute
{
    public LogicPhase Phase { get; } = phase;
}
