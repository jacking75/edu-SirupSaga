using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp.Syntax;
using Microsoft.CodeAnalysis.Diagnostics;

namespace Mmo.Analyzers;

[DiagnosticAnalyzer(LanguageNames.CSharp)]
public sealed class OwnershipBoundaryAnalyzer : DiagnosticAnalyzer
{
    public const string OwnershipId = "MMOOWN001";
    public const string IoId = "MMOIO001";
    public const string NetworkId = "MMONET001";

    private static readonly DiagnosticDescriptor Ownership = new(OwnershipId,
        "월드 소유 객체를 비동기 경계로 캡처할 수 없다",
        "'{0}' 소유 객체를 비동기 작업에 캡처하지 말고 값 DTO로 복사한다", "Ownership",
        DiagnosticSeverity.Error, isEnabledByDefault: true);
    private static readonly DiagnosticDescriptor Io = new(IoId,
        "IO는 페이즈 0에서만 시작한다", "{0} 호출은 페이즈 {1}에서 허용되지 않는다", "Ownership",
        DiagnosticSeverity.Error, isEnabledByDefault: true);
    private static readonly DiagnosticDescriptor Network = new(NetworkId,
        "공간 변경 페이즈에서 직접 송신할 수 없다", "{0} 호출은 페이즈 {1}에서 허용되지 않는다", "Ownership",
        DiagnosticSeverity.Error, isEnabledByDefault: true);

    public override ImmutableArray<DiagnosticDescriptor> SupportedDiagnostics
        => [Ownership, Io, Network];

    public override void Initialize(AnalysisContext context)
    {
        context.ConfigureGeneratedCodeAnalysis(GeneratedCodeAnalysisFlags.None);
        context.EnableConcurrentExecution();
        context.RegisterSyntaxNodeAction(AnalyzeInvocation,
            Microsoft.CodeAnalysis.CSharp.SyntaxKind.InvocationExpression);
    }

    private static void AnalyzeInvocation(SyntaxNodeAnalysisContext context)
    {
        var invocation = (InvocationExpressionSyntax)context.Node;
        if (context.SemanticModel.GetSymbolInfo(invocation).Symbol is not IMethodSymbol target) return;
        var phase = GetPhase(context.ContainingSymbol as IMethodSymbol);
        if (phase is { } value)
        {
            if (value != "Zero" && IsIo(target))
                context.ReportDiagnostic(Diagnostic.Create(Io, invocation.GetLocation(),
                    target.ToDisplayString(SymbolDisplayFormat.MinimallyQualifiedFormat), value));
            if (value is "B" or "C" && IsNetwork(target))
                context.ReportDiagnostic(Diagnostic.Create(Network, invocation.GetLocation(),
                    target.Name, value));
        }

        if (!IsAsyncBoundary(target)) return;
        foreach (var argument in invocation.ArgumentList.Arguments)
        {
            if (argument.Expression is not AnonymousFunctionExpressionSyntax lambda) continue;
            foreach (var identifier in lambda.DescendantNodes().OfType<IdentifierNameSyntax>())
            {
                var symbol = context.SemanticModel.GetSymbolInfo(identifier).Symbol;
                if (symbol is not (ILocalSymbol or IParameterSymbol or IFieldSymbol)) continue;
                if (lambda.Span.Contains(symbol.Locations.FirstOrDefault()?.SourceSpan ?? default)) continue;
                var type = symbol switch
                {
                    ILocalSymbol local => local.Type,
                    IParameterSymbol parameter => parameter.Type,
                    IFieldSymbol field => field.Type,
                    _ => null,
                };
                if (!IsOwned(type)) continue;
                context.ReportDiagnostic(Diagnostic.Create(Ownership, identifier.GetLocation(), symbol.Name));
            }
        }
    }

    private static string? GetPhase(IMethodSymbol? method)
    {
        for (var current = method; current is not null; current = current.ContainingSymbol as IMethodSymbol)
            foreach (var attr in current.GetAttributes())
                if (attr.AttributeClass?.ToDisplayString() == "Mmo.Core.LogicPhaseAttribute"
                    && attr.ConstructorArguments.Length == 1
                    && attr.ConstructorArguments[0].Value is int phase)
                    return phase switch { 0 => "Zero", 1 => "A", 2 => "B", 3 => "C", 4 => "D", _ => null };
        return null;
    }

    private static bool IsIo(IMethodSymbol method)
    {
        string type = method.ContainingType.Name;
        return type is "IAccountStore" or "IEconomyStore" or "IAuctionRepository"
            or "IMailRepository" or "IGuildRepository" or "AsyncBridge";
    }

    private static bool IsNetwork(IMethodSymbol method)
        => method.Name is "TrySend" or "SendAsync"
           && method.ContainingNamespace.ToDisplayString() is "Mmo.Net" or "Mmo.Server";

    private static bool IsAsyncBoundary(IMethodSymbol method)
        => method.ContainingType.ToDisplayString() == "System.Threading.Tasks.Task" && method.Name == "Run"
           || method.ContainingType.ToDisplayString() == "System.Threading.ThreadPool"
              && method.Name.Contains("QueueUserWorkItem", StringComparison.Ordinal)
           || method.ContainingType.Name == "AsyncBridge" && method.Name == "Run";

    private static bool IsOwned(ITypeSymbol? type)
    {
        for (var current = type as INamedTypeSymbol; current is not null; current = current.BaseType)
            if (current.Name is "Actor" or "Player" or "Monster" or "World" or "Section" or "Guild"
                or "ClientConnection") return true;
        return false;
    }
}
